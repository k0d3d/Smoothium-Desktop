/*
 * wlr-layer-shell surfaces: arranged by the compositor, drawn in the scene's
 * display list and routed input before the scene.
 */
#define _GNU_SOURCE
#include "compositor/layer.h"

#include <math.h>
#include <wayland-server-core.h>
#include <wlr/types/wlr_compositor.h>
#include <wlr/types/wlr_cursor.h>
#include <wlr/types/wlr_layer_shell_v1.h>
#include <wlr/types/wlr_output.h>
#include <wlr/types/wlr_xdg_shell.h>
#include <wlr/util/log.h>

#include "core/util.h"
#include "compositor/input.h"
#include "stage/display.h"

struct layers {
    struct server *server;
    struct wlr_layer_shell_v1 *shell;
    struct wl_list surfaces; /* struct layer_surface.link */
    struct layer_surface *keyboard;
    struct wl_listener new_surface;
};

struct layer_surface {
    struct layers *layers;
    struct wl_list link;
    struct wlr_layer_surface_v1 *layer;
    struct output *output;
    struct box box;
    bool mapped;
    uint64_t serial;
    struct wl_listener commit, map, unmap, destroy, new_popup;
};

struct layer_popup {
    struct wlr_xdg_popup *popup;
    struct wl_listener commit, reposition, destroy;
};

static void layer_arrange(struct layer_surface *surface, bool configure);
static void arrange_output(struct output *output);

static void layer_damage(struct layer_surface *surface) {
    surface->serial++;
    if (!surface->output || surface->output->closing) return;
    display_invalidate(surface->output);
    output_request_frame(surface->output);
}

/* A positive zone reserves its edge only when the surface is anchored to that
 * edge alone, or to it and both perpendicular edges; anything else is zero. */
static bool zone_edge(const struct wlr_layer_surface_v1_state *state) {
    if (state->exclusive_zone <= 0) return false;
    uint32_t a = state->anchor;
    bool top = a & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP;
    bool bottom = a & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM;
    bool left = a & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT;
    bool right = a & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT;
    return ((top != bottom) && (left == right)) || ((left != right) && (top == bottom));
}

/* The topmost keyboard-exclusive layer, or none; the list is bottom first. */
static struct layer_surface *top_keyboard(struct layers *layers) {
    struct layer_surface *found = NULL;
    for (int level = ZWLR_LAYER_SHELL_V1_LAYER_OVERLAY;
         level >= ZWLR_LAYER_SHELL_V1_LAYER_TOP; level--) {
        struct layer_surface *surface;
        wl_list_for_each_reverse(surface, &layers->surfaces, link) {
            if (!surface->mapped || surface->layer->current.layer != (uint32_t)level) continue;
            if (surface->layer->current.keyboard_interactive ==
                ZWLR_LAYER_SURFACE_V1_KEYBOARD_INTERACTIVITY_EXCLUSIVE) {
                found = surface;
                break;
            }
        }
        if (found) break;
    }
    return found;
}

static void update_keyboard(struct layers *layers, struct layer_surface *surface) {
    layers->keyboard = surface;
    keyboard_sync_focus(layers->server);
}

/* Each output's positive exclusive zones, summed per edge, become the work area. */
static bool update_reservations(struct layers *layers) {
    bool changed = false;
    struct output *output;
    wl_list_for_each(output, &layers->server->outputs, link) {
        double top = 0, right = 0, bottom = 0, left = 0;
        struct layer_surface *surface;
        wl_list_for_each(surface, &layers->surfaces, link) {
            if (!surface->mapped || surface->output != output) continue;
            const struct wlr_layer_surface_v1_state *state = &surface->layer->current;
            if (!zone_edge(state)) continue;
            double zone = state->exclusive_zone;
            uint32_t anchor = state->anchor;
            if ((anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP) &&
                !(anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM))
                top += zone;
            else if ((anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM) &&
                     !(anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP))
                bottom += zone;
            if ((anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT) &&
                !(anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT))
                left += zone;
            else if ((anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT) &&
                     !(anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT))
                right += zone;
        }
        left = fmin(left, output->width);
        right = fmin(right, output->width);
        top = fmin(top, output->height);
        bottom = fmin(bottom, output->height);
        if (left != output->layer_reserve_left || right != output->layer_reserve_right ||
            top != output->layer_reserve_top || bottom != output->layer_reserve_bottom) {
            output->layer_reserve_left = left;
            output->layer_reserve_right = right;
            output->layer_reserve_top = top;
            output->layer_reserve_bottom = bottom;
            changed = true;
        }
    }
    if (changed) outputs_layer_reservations_changed(layers->server);
    return changed;
}

static void arrange_output(struct output *output) {
    struct layers *layers = output->server->layers;
    if (!layers) return;
    struct layer_surface *surface;
    wl_list_for_each(surface, &layers->surfaces, link) {
        if (surface->output != output) continue;
        layer_arrange(surface, true);
        layer_arrange(surface, false);
        layer_damage(surface);
    }
}

static void layer_commit(struct wl_listener *listener, void *data) {
    struct layer_surface *surface = wl_container_of(listener, surface, commit);
    struct wlr_layer_surface_v1 *layer = surface->layer;
    bool initial = layer->initial_commit;
    if (initial) layer->initial_commit = false;
    uint32_t changed = layer->current.committed &
                       (WLR_LAYER_SURFACE_V1_STATE_DESIRED_SIZE |
                        WLR_LAYER_SURFACE_V1_STATE_ANCHOR |
                        WLR_LAYER_SURFACE_V1_STATE_MARGIN |
                        WLR_LAYER_SURFACE_V1_STATE_EXCLUSIVE_ZONE |
                        WLR_LAYER_SURFACE_V1_STATE_LAYER);
    bool reservations = update_reservations(surface->layers);
    if (reservations) arrange_output(surface->output);
    else layer_arrange(surface, initial || (changed & (WLR_LAYER_SURFACE_V1_STATE_DESIRED_SIZE |
                                                       WLR_LAYER_SURFACE_V1_STATE_ANCHOR |
                                                       WLR_LAYER_SURFACE_V1_STATE_MARGIN)));
    layer_damage(surface);
}

static void layer_map(struct wl_listener *listener, void *data) {
    struct layer_surface *surface = wl_container_of(listener, surface, map);
    surface->mapped = true;
    if (update_reservations(surface->layers)) arrange_output(surface->output);
    else layer_arrange(surface, false);
    layer_damage(surface);
    if (surface->layer->current.keyboard_interactive ==
        ZWLR_LAYER_SURFACE_V1_KEYBOARD_INTERACTIVITY_EXCLUSIVE) {
        update_keyboard(surface->layers, top_keyboard(surface->layers));
    }
}

static void layer_unmap(struct wl_listener *listener, void *data) {
    struct layer_surface *surface = wl_container_of(listener, surface, unmap);
    surface->mapped = false;
    if (update_reservations(surface->layers)) arrange_output(surface->output);
    if (surface->layers->keyboard == surface) {
        struct layer_surface *next = top_keyboard(surface->layers);
        update_keyboard(surface->layers, next);
    }
    layer_damage(surface);
}

static void layer_destroy(struct wl_listener *listener, void *data) {
    struct layer_surface *surface = wl_container_of(listener, surface, destroy);
    struct layers *layers = surface->layers;
    struct output *output = surface->output;
    input_forget_layer(layers->server, surface);
    if (layers->keyboard == surface) update_keyboard(layers, NULL);
    wl_list_remove(&surface->commit.link);
    wl_list_remove(&surface->map.link);
    wl_list_remove(&surface->unmap.link);
    wl_list_remove(&surface->destroy.link);
    wl_list_remove(&surface->new_popup.link);
    wl_list_remove(&surface->link);
    if (update_reservations(layers) && output && !output->closing) arrange_output(output);
    if (output && !output->closing) {
        display_invalidate(output);
        output_request_frame(output);
    }
    free(surface);
}

static void layer_popup_damage(struct wlr_xdg_popup *popup) {
    if (!popup || !popup->parent) return;
    struct wlr_surface *root = wlr_surface_get_root_surface(popup->parent);
    struct wlr_layer_surface_v1 *layer =
        root ? wlr_layer_surface_v1_try_from_wlr_surface(root) : NULL;
    struct layer_surface *surface = layer ? layer->data : NULL;
    if (surface) layer_damage(surface);
}

static void layer_popup_commit(struct wl_listener *listener, void *data) {
    struct layer_popup *popup = wl_container_of(listener, popup, commit);
    layer_popup_damage(popup->popup);
    if (popup->popup->base->initial_commit) {
        layers_unconstrain_popup(popup->popup);
        wlr_xdg_surface_schedule_configure(popup->popup->base);
    }
}

static void layer_popup_reposition(struct wl_listener *listener, void *data) {
    struct layer_popup *popup = wl_container_of(listener, popup, reposition);
    layers_unconstrain_popup(popup->popup);
    layer_popup_damage(popup->popup);
}

static void layer_popup_destroy(struct wl_listener *listener, void *data) {
    struct layer_popup *popup = wl_container_of(listener, popup, destroy);
    layer_popup_damage(popup->popup);
    wl_list_remove(&popup->commit.link);
    wl_list_remove(&popup->reposition.link);
    wl_list_remove(&popup->destroy.link);
    free(popup);
}

static void layer_new_popup(struct wl_listener *listener, void *data) {
    struct wlr_xdg_popup *xdg_popup = data;
    struct layer_popup *popup = calloc(1, sizeof(*popup));
    if (!popup) return;
    popup->popup = xdg_popup;
    popup->commit.notify = layer_popup_commit;
    wl_signal_add(&xdg_popup->base->surface->events.commit, &popup->commit);
    popup->reposition.notify = layer_popup_reposition;
    wl_signal_add(&xdg_popup->events.reposition, &popup->reposition);
    popup->destroy.notify = layer_popup_destroy;
    wl_signal_add(&xdg_popup->events.destroy, &popup->destroy);
}

static void new_surface(struct wl_listener *listener, void *data) {
    struct layers *layers = wl_container_of(listener, layers, new_surface);
    struct wlr_layer_surface_v1 *layer = data;
    struct server *server = layers->server;
    struct output *output = layer->output ? output_for_wlr(server, layer->output) : NULL;
    if (!output) {
        /* A surface with no output follows the pointer, as the protocol asks. */
        output = output_at(server, server->cursor->x, server->cursor->y);
        if (!output) {
            wlr_layer_surface_v1_destroy(layer);
            return;
        }
        layer->output = output->wlr_output;
    }
    struct layer_surface *surface = calloc(1, sizeof(*surface));
    if (!surface) {
        wlr_layer_surface_v1_destroy(layer);
        return;
    }
    surface->layers = layers;
    surface->layer = layer;
    surface->output = output;
    layer->data = surface;
    wl_list_insert(layers->surfaces.prev, &surface->link);
    surface->commit.notify = layer_commit;
    wl_signal_add(&layer->surface->events.commit, &surface->commit);
    surface->map.notify = layer_map;
    wl_signal_add(&layer->surface->events.map, &surface->map);
    surface->unmap.notify = layer_unmap;
    wl_signal_add(&layer->surface->events.unmap, &surface->unmap);
    surface->destroy.notify = layer_destroy;
    wl_signal_add(&layer->events.destroy, &surface->destroy);
    surface->new_popup.notify = layer_new_popup;
    wl_signal_add(&layer->events.new_popup, &surface->new_popup);
}

/* The zones earlier surfaces on the same output take from each edge, so panels
 * on one edge stack instead of covering each other. */
static void edge_offsets(struct layer_surface *surface, double *top, double *bottom,
                         double *left, double *right) {
    *top = 0;
    *bottom = 0;
    *left = 0;
    *right = 0;
    struct layer_surface *other;
    wl_list_for_each(other, &surface->layers->surfaces, link) {
        if (other == surface) break;
        if (!other->mapped || other->output != surface->output) continue;
        const struct wlr_layer_surface_v1_state *state = &other->layer->current;
        if (!zone_edge(state)) continue;
        uint32_t a = state->anchor;
        double zone = state->exclusive_zone;
        if ((a & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP) &&
            !(a & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM))
            *top += zone;
        else if ((a & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM) &&
                 !(a & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP))
            *bottom += zone;
        if ((a & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT) &&
            !(a & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT))
            *left += zone;
        else if ((a & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT) &&
                 !(a & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT))
            *right += zone;
    }
    if (surface->output) {
        *top = fmin(*top, surface->output->height);
        *bottom = fmin(*bottom, surface->output->height);
        *left = fmin(*left, surface->output->width);
        *right = fmin(*right, surface->output->width);
    }
}

static void layer_arrange(struct layer_surface *surface, bool configure) {
    struct wlr_layer_surface_v1 *layer = surface->layer;
    struct wlr_layer_surface_v1_state *state = &layer->current;
    if (!surface->output) return;
    struct output *output = surface->output;
    int output_width = (int)output->width;
    int output_height = (int)output->height;
    /* A zero-zone surface moves out of the way of exclusive zones; a positive
     * one owns its edge (after earlier panels there); a negative one extends
     * over the whole output. */
    bool stretch = state->exclusive_zone < 0;
    bool avoid = !stretch && !zone_edge(state);
    double top_used = 0, bottom_used = 0, left_used = 0, right_used = 0;
    if (!avoid && !stretch) edge_offsets(surface, &top_used, &bottom_used, &left_used, &right_used);
    int origin_x = avoid ? (int)output->layer_reserve_left : (int)left_used;
    int origin_y = avoid ? (int)output->layer_reserve_top : (int)top_used;
    int available_width = avoid ? MAX(0, output_width - (int)output->layer_reserve_left -
                                             (int)output->layer_reserve_right)
                                : stretch ? output_width
                                          : MAX(0, output_width - (int)left_used - (int)right_used);
    int available_height = avoid ? MAX(0, output_height - (int)output->layer_reserve_top -
                                              (int)output->layer_reserve_bottom)
                                 : stretch ? output_height
                                           : MAX(0, output_height - (int)top_used - (int)bottom_used);
    uint32_t width = state->desired_width;
    uint32_t height = state->desired_height;
    if ((state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT) &&
        (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT))
        width = MAX(0, available_width - state->margin.left - state->margin.right);
    if ((state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP) &&
        (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM))
        height = MAX(0, available_height - state->margin.top - state->margin.bottom);
    if (configure) wlr_layer_surface_v1_configure(layer, width, height);

    int w = layer->surface->current.width;
    int h = layer->surface->current.height;
    if (w <= 0 || h <= 0) return;
    int x;
    if ((state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT) &&
        (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT))
        x = origin_x + state->margin.left;
    else if (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT)
        x = origin_x + available_width - state->margin.right - w;
    else if (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT)
        x = origin_x + state->margin.left;
    else
        x = origin_x + (available_width - w) / 2;
    int y;
    if ((state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP) &&
        (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM))
        y = origin_y + state->margin.top;
    else if (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM)
        y = origin_y + available_height - state->margin.bottom - h;
    else if (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP)
        y = origin_y + state->margin.top;
    else
        y = origin_y + (available_height - h) / 2;
    surface->box = (struct box){x, y, w, h};
}

void layers_init(struct server *server) {
    struct layers *layers = calloc(1, sizeof(*layers));
    if (!layers) return;
    layers->server = server;
    layers->shell = wlr_layer_shell_v1_create(server->wl_display, 4);
    if (!layers->shell) {
        free(layers);
        return;
    }
    wl_list_init(&layers->surfaces);
    layers->new_surface.notify = new_surface;
    wl_signal_add(&layers->shell->events.new_surface, &layers->new_surface);
    server->layers = layers;
}

void layers_finish(struct server *server) {
    struct layers *layers = server->layers;
    if (!layers) return;
    struct layer_surface *surface, *next;
    wl_list_for_each_safe(surface, next, &layers->surfaces, link) {
        wlr_layer_surface_v1_destroy(surface->layer);
    }
    wl_list_remove(&layers->new_surface.link);
    free(layers);
    server->layers = NULL;
}

void layers_arrange(struct output *output) {
    if (!output || !output->server->layers) return;
    update_reservations(output->server->layers);
    arrange_output(output);
}

void layers_output_gone(struct server *server, struct output *output) {
    struct layers *layers = server->layers;
    if (!layers) return;
    struct layer_surface *surface, *next;
    wl_list_for_each_safe(surface, next, &layers->surfaces, link) {
        if (surface->output == output) wlr_layer_surface_v1_destroy(surface->layer);
    }
}

static void visit_surface(struct wlr_surface *surface, int x, int y, void *data) {
    struct {
        layer_visit visit;
        struct layer_surface *layer;
        void *data;
    } *visit = data;
    visit->visit(surface, (int)visit->layer->box.x + x, (int)visit->layer->box.y + y,
                 visit->layer, visit->data);
}

void layers_visit(struct output *output, bool above, layer_visit visit, void *data) {
    if (!output || !output->server->layers) return;
    struct layers *layers = output->server->layers;
    int levels[2] = {above ? ZWLR_LAYER_SHELL_V1_LAYER_TOP : ZWLR_LAYER_SHELL_V1_LAYER_BACKGROUND,
                     above ? ZWLR_LAYER_SHELL_V1_LAYER_OVERLAY : ZWLR_LAYER_SHELL_V1_LAYER_BOTTOM};
    for (int i = 0; i < 2; i++) {
        struct layer_surface *surface;
        wl_list_for_each(surface, &layers->surfaces, link) {
            if (!surface->mapped || surface->output != output ||
                surface->layer->current.layer != (uint32_t)levels[i])
                continue;
            struct {
                layer_visit visit;
                struct layer_surface *layer;
                void *data;
            } context = {visit, surface, data};
            wlr_layer_surface_v1_for_each_surface(surface->layer, visit_surface, &context);
            wlr_layer_surface_v1_for_each_popup_surface(surface->layer, visit_surface, &context);
        }
    }
}

static struct wlr_surface *layer_leaf(struct layer_surface *surface, double x, double y,
                                      double *sx, double *sy) {
    double lx = x - surface->box.x, ly = y - surface->box.y;
    struct wlr_surface *leaf =
        wlr_layer_surface_v1_popup_surface_at(surface->layer, lx, ly, sx, sy);
    if (!leaf) leaf = wlr_layer_surface_v1_surface_at(surface->layer, lx, ly, sx, sy);
    return leaf;
}

struct layer_surface *layers_at(struct output *output, double x, double y,
                                struct wlr_surface **leaf, double *sx, double *sy) {
    if (!output || !output->server->layers) return NULL;
    struct layers *layers = output->server->layers;
    for (int level = ZWLR_LAYER_SHELL_V1_LAYER_OVERLAY;
         level >= ZWLR_LAYER_SHELL_V1_LAYER_TOP; level--) {
        struct layer_surface *surface;
        wl_list_for_each_reverse(surface, &layers->surfaces, link) {
            if (!surface->mapped || surface->output != output ||
                surface->layer->current.layer != (uint32_t)level)
                continue;
            double lx = x - surface->box.x, ly = y - surface->box.y;
            /* A popup (menu) may extend beyond its panel. */
            struct wlr_surface *found =
                wlr_layer_surface_v1_popup_surface_at(surface->layer, lx, ly, sx, sy);
            if (!found) {
                if (x < surface->box.x || y < surface->box.y ||
                    x >= surface->box.x + surface->box.width ||
                    y >= surface->box.y + surface->box.height)
                    continue;
                found = wlr_layer_surface_v1_surface_at(surface->layer, lx, ly, sx, sy);
            }
            if (!found) continue;
            *leaf = found;
            return surface;
        }
    }
    return NULL;
}

struct wlr_surface *layers_surface_at(struct layer_surface *surface, double x, double y,
                                      double *sx, double *sy) {
    if (!surface) return NULL;
    double lx = x - surface->box.x, ly = y - surface->box.y;
    struct wlr_surface *leaf = layer_leaf(surface, x, y, sx, sy);
    if (leaf) return leaf;
    *sx = lx;
    *sy = ly;
    return surface->layer->surface;
}

struct box layers_box(struct layer_surface *surface) {
    return surface ? surface->box : (struct box){0};
}

uint64_t layers_serial(struct layer_surface *surface) {
    return surface ? surface->serial : 0;
}

void layers_unconstrain_popup(struct wlr_xdg_popup *popup) {
    if (!popup || !popup->parent) return;
    struct wlr_surface *root = wlr_surface_get_root_surface(popup->parent);
    struct wlr_layer_surface_v1 *layer =
        root ? wlr_layer_surface_v1_try_from_wlr_surface(root) : NULL;
    struct layer_surface *surface = layer ? layer->data : NULL;
    if (!surface || !surface->output) return;
    /* wlroots takes the box in the parent root surface's coordinates, which is
     * the panel; negative origin lets the menu extend over the whole output. */
    struct wlr_box box = {
        -(int)floor(surface->box.x), -(int)floor(surface->box.y),
        (int)ceil(surface->output->width), (int)ceil(surface->output->height),
    };
    wlr_xdg_popup_unconstrain_from_box(popup, &box);
}

struct wlr_surface *layers_keyboard_surface(struct server *server) {
    struct layers *layers = server->layers;
    if (!layers || !layers->keyboard || !layers->keyboard->mapped) return NULL;
    return layers->keyboard->layer->surface;
}

void layers_focus_keyboard(struct server *server, struct layer_surface *surface) {
    if (!server->layers || !surface || !surface->mapped) return;
    update_keyboard(server->layers, surface);
}

void layers_clear_keyboard(struct server *server, struct layer_surface *surface) {
    struct layers *layers = server->layers;
    if (!layers || layers->keyboard != surface) return;
    update_keyboard(layers, top_keyboard(layers));
}

void layers_clicked_outside(struct server *server) {
    struct layers *layers = server->layers;
    if (!layers || !layers->keyboard || !layers->keyboard->mapped) return;
    if (layers->keyboard->layer->current.keyboard_interactive ==
        ZWLR_LAYER_SURFACE_V1_KEYBOARD_INTERACTIVITY_ON_DEMAND)
        update_keyboard(layers, top_keyboard(layers));
}

bool layers_keyboard_on_demand(struct layer_surface *surface) {
    return surface && surface->layer->current.keyboard_interactive ==
                          ZWLR_LAYER_SURFACE_V1_KEYBOARD_INTERACTIVITY_ON_DEMAND;
}

bool layers_keyboard_exclusive(struct layer_surface *surface) {
    return surface && surface->layer->current.keyboard_interactive ==
                          ZWLR_LAYER_SURFACE_V1_KEYBOARD_INTERACTIVITY_EXCLUSIVE;
}
