/*
 * wlr-layer-shell surfaces: arranged by the compositor, drawn in the scene's
 * display list and routed input before the scene. See layer.h for what is not
 * arranged yet.
 */
#define _GNU_SOURCE
#include "compositor/layer.h"

#include <wayland-server-core.h>
#include <wlr/types/wlr_compositor.h>
#include <wlr/types/wlr_cursor.h>
#include <wlr/types/wlr_layer_shell_v1.h>
#include <wlr/types/wlr_output.h>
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
    struct wl_listener commit, map, unmap, destroy;
};

static void layer_arrange(struct layer_surface *surface, bool configure);

static void layer_damage(struct layer_surface *surface) {
    surface->serial++;
    if (!surface->output) return;
    display_invalidate(surface->output);
    output_request_frame(surface->output);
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

static void layer_commit(struct wl_listener *listener, void *data) {
    struct layer_surface *surface = wl_container_of(listener, surface, commit);
    struct wlr_layer_surface_v1 *layer = surface->layer;
    if (layer->initial_commit) {
        layer->initial_commit = false;
        layer_arrange(surface, true);
    } else {
        uint32_t changed = layer->current.committed &
                           (WLR_LAYER_SURFACE_V1_STATE_DESIRED_SIZE |
                            WLR_LAYER_SURFACE_V1_STATE_ANCHOR |
                            WLR_LAYER_SURFACE_V1_STATE_MARGIN |
                            WLR_LAYER_SURFACE_V1_STATE_EXCLUSIVE_ZONE |
                            WLR_LAYER_SURFACE_V1_STATE_LAYER);
        layer_arrange(surface, changed != 0);
    }
    layer_damage(surface);
}

static void layer_map(struct wl_listener *listener, void *data) {
    struct layer_surface *surface = wl_container_of(listener, surface, map);
    surface->mapped = true;
    layer_arrange(surface, false);
    layer_damage(surface);
    if (surface->layer->current.keyboard_interactive ==
        ZWLR_LAYER_SURFACE_V1_KEYBOARD_INTERACTIVITY_EXCLUSIVE) {
        update_keyboard(surface->layers, top_keyboard(surface->layers));
    }
}

static void layer_unmap(struct wl_listener *listener, void *data) {
    struct layer_surface *surface = wl_container_of(listener, surface, unmap);
    surface->mapped = false;
    if (surface->layers->keyboard == surface) {
        struct layer_surface *next = top_keyboard(surface->layers);
        update_keyboard(surface->layers, next);
    }
    layer_damage(surface);
}

static void layer_destroy(struct wl_listener *listener, void *data) {
    struct layer_surface *surface = wl_container_of(listener, surface, destroy);
    struct layers *layers = surface->layers;
    input_forget_layer(layers->server, surface);
    if (layers->keyboard == surface) update_keyboard(layers, NULL);
    wl_list_remove(&surface->commit.link);
    wl_list_remove(&surface->map.link);
    wl_list_remove(&surface->unmap.link);
    wl_list_remove(&surface->destroy.link);
    wl_list_remove(&surface->link);
    if (surface->output && !surface->output->closing) {
        display_invalidate(surface->output);
        output_request_frame(surface->output);
    }
    free(surface);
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
}

static void layer_arrange(struct layer_surface *surface, bool configure) {
    struct wlr_layer_surface_v1 *layer = surface->layer;
    struct wlr_layer_surface_v1_state *state = &layer->current;
    if (!surface->output) return;
    int available_width = (int)surface->output->width;
    int available_height = (int)surface->output->height;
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
        x = state->margin.left;
    else if (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT)
        x = available_width - state->margin.right - w;
    else if (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT)
        x = state->margin.left;
    else
        x = (available_width - w) / 2;
    int y;
    if ((state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP) &&
        (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM))
        y = state->margin.top;
    else if (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_BOTTOM)
        y = available_height - state->margin.bottom - h;
    else if (state->anchor & ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP)
        y = state->margin.top;
    else
        y = (available_height - h) / 2;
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
    struct layers *layers = output->server->layers;
    struct layer_surface *surface;
    wl_list_for_each(surface, &layers->surfaces, link) {
        if (surface->output != output) continue;
        layer_arrange(surface, true);
        layer_arrange(surface, false);
        layer_damage(surface);
    }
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
    /* Only the layers drawn above the scene take input; windows cover bottom and background. */
    for (int level = ZWLR_LAYER_SHELL_V1_LAYER_OVERLAY;
         level >= ZWLR_LAYER_SHELL_V1_LAYER_TOP; level--) {
        struct layer_surface *surface;
        wl_list_for_each_reverse(surface, &layers->surfaces, link) {
            if (!surface->mapped || surface->output != output ||
                surface->layer->current.layer != (uint32_t)level)
                continue;
            if (x < surface->box.x || y < surface->box.y ||
                x >= surface->box.x + surface->box.width ||
                y >= surface->box.y + surface->box.height)
                continue;
            struct wlr_surface *found = layer_leaf(surface, x, y, sx, sy);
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
