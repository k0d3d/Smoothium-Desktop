/* A minimal wlr-layer-shell client: a top panel with an 80px exclusive zone
 * and a popup that must be slid back onto the output. tests/layer-panel-smoke.sh
 * uses it to check both the work area the world sees and popup constraining. */
#define _GNU_SOURCE
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
#include <wayland-client.h>

#include "wlr-layer-shell-unstable-v1-client-protocol.h"
#include "xdg-shell-client-protocol.h"

struct panel {
    struct wl_display *display;
    struct wl_registry *registry;
    struct wl_compositor *compositor;
    struct wl_shm *shm;
    struct xdg_wm_base *wm_base;
    struct zwlr_layer_shell_v1 *shell;
    struct wl_surface *surface;
    struct zwlr_layer_surface_v1 *layer;
    struct wl_surface *popup_surface;
    struct xdg_surface *popup_xdg;
    struct xdg_popup *popup;
    struct wl_buffer *buffer;
    int configured;
};

static void layer_configure(void *data, struct zwlr_layer_surface_v1 *layer, uint32_t serial,
                            uint32_t width, uint32_t height) {
    struct panel *panel = data;
    printf("configured %ux%u\n", width, height);
    fflush(stdout);
    if (!width || !height) return;
    zwlr_layer_surface_v1_ack_configure(layer, serial);
    int stride = (int)width * 4;
    size_t size = (size_t)stride * height;
    int fd = memfd_create("layer-panel", MFD_CLOEXEC);
    if (fd < 0 || ftruncate(fd, (off_t)size) < 0) {
        perror("layer-panel buffer");
        exit(1);
    }
    uint32_t *pixels = mmap(NULL, size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    if (pixels == MAP_FAILED) {
        perror("layer-panel mmap");
        exit(1);
    }
    for (size_t i = 0; i < (size_t)width * height; i++) pixels[i] = 0xff3366cc;
    struct wl_shm_pool *pool = wl_shm_create_pool(panel->shm, fd, (int32_t)size);
    panel->buffer = wl_shm_pool_create_buffer(pool, 0, width, height, stride,
                                               WL_SHM_FORMAT_ARGB8888);
    wl_shm_pool_destroy(pool);
    close(fd);
    wl_surface_attach(panel->surface, panel->buffer, 0, 0);
    wl_surface_damage(panel->surface, 0, 0, (int32_t)width, (int32_t)height);
    wl_surface_commit(panel->surface);
    panel->configured = 1;
}

static void layer_closed(void *data, struct zwlr_layer_surface_v1 *layer) {
    (void)data;
    (void)layer;
    exit(0);
}

static const struct zwlr_layer_surface_v1_listener layer_listener = {
    .configure = layer_configure,
    .closed = layer_closed,
};

static void popup_surface_configure(void *data, struct xdg_surface *surface, uint32_t serial) {
    (void)data;
    xdg_surface_ack_configure(surface, serial);
}

static const struct xdg_surface_listener popup_surface_listener = {
    .configure = popup_surface_configure,
};

static void popup_configure(void *data, struct xdg_popup *popup, int32_t x, int32_t y,
                            int32_t width, int32_t height) {
    struct panel *panel = data;
    (void)popup;
    printf("popup %d %d %dx%d\n", x, y, width, height);
    fflush(stdout);
    wl_surface_commit(panel->popup_surface);
}

static void popup_done(void *data, struct xdg_popup *popup) {
    (void)data;
    (void)popup;
}

static void popup_repositioned(void *data, struct xdg_popup *popup, uint32_t token) {
    (void)data;
    (void)popup;
    (void)token;
}

static const struct xdg_popup_listener popup_listener = {
    .configure = popup_configure,
    .popup_done = popup_done,
    .repositioned = popup_repositioned,
};

/* A menu at x=900 on a 1024-wide output: the compositor must slide it back on. */
static void create_popup(struct panel *panel) {
    panel->popup_surface = wl_compositor_create_surface(panel->compositor);
    panel->popup_xdg = xdg_wm_base_get_xdg_surface(panel->wm_base, panel->popup_surface);
    xdg_surface_add_listener(panel->popup_xdg, &popup_surface_listener, panel);
    struct xdg_positioner *positioner = xdg_wm_base_create_positioner(panel->wm_base);
    xdg_positioner_set_size(positioner, 200, 100);
    xdg_positioner_set_anchor_rect(positioner, 900, 500, 1, 1);
    xdg_positioner_set_anchor(positioner, XDG_POSITIONER_ANCHOR_TOP_LEFT);
    xdg_positioner_set_gravity(positioner, XDG_POSITIONER_GRAVITY_BOTTOM_RIGHT);
    xdg_positioner_set_constraint_adjustment(positioner,
                                            XDG_POSITIONER_CONSTRAINT_ADJUSTMENT_SLIDE_X |
                                                XDG_POSITIONER_CONSTRAINT_ADJUSTMENT_SLIDE_Y);
    panel->popup = xdg_surface_get_popup(panel->popup_xdg, NULL, positioner);
    xdg_positioner_destroy(positioner);
    xdg_popup_add_listener(panel->popup, &popup_listener, panel);
    zwlr_layer_surface_v1_get_popup(panel->layer, panel->popup);
    wl_surface_commit(panel->popup_surface);
}

static void wm_base_ping(void *data, struct xdg_wm_base *wm_base, uint32_t serial) {
    (void)data;
    xdg_wm_base_pong(wm_base, serial);
}

static const struct xdg_wm_base_listener wm_base_listener = {
    .ping = wm_base_ping,
};

static void registry_global(void *data, struct wl_registry *registry, uint32_t name,
                            const char *interface, uint32_t version) {
    struct panel *panel = data;
    if (!strcmp(interface, wl_compositor_interface.name) && version >= 4) {
        panel->compositor = wl_registry_bind(registry, name, &wl_compositor_interface, 4);
    } else if (!strcmp(interface, wl_shm_interface.name)) {
        panel->shm = wl_registry_bind(registry, name, &wl_shm_interface, 1);
    } else if (!strcmp(interface, xdg_wm_base_interface.name)) {
        panel->wm_base = wl_registry_bind(registry, name, &xdg_wm_base_interface, 1);
        xdg_wm_base_add_listener(panel->wm_base, &wm_base_listener, panel);
    } else if (!strcmp(interface, zwlr_layer_shell_v1_interface.name)) {
        panel->shell = wl_registry_bind(registry, name, &zwlr_layer_shell_v1_interface,
                                        version < 4 ? version : 4);
    }
}

static void registry_remove(void *data, struct wl_registry *registry, uint32_t name) {
    (void)data;
    (void)registry;
    (void)name;
}

static const struct wl_registry_listener registry_listener = {
    .global = registry_global,
    .global_remove = registry_remove,
};

int main(void) {
    struct panel panel = {0};
    panel.display = wl_display_connect(NULL);
    if (!panel.display) {
        fprintf(stderr, "layer-panel: no Wayland display\n");
        return 1;
    }
    panel.registry = wl_display_get_registry(panel.display);
    wl_registry_add_listener(panel.registry, &registry_listener, &panel);
    wl_display_roundtrip(panel.display);
    if (!panel.compositor || !panel.shm || !panel.shell || !panel.wm_base) {
        fprintf(stderr, "layer-panel: compositor, shm, layer-shell or xdg-shell missing\n");
        return 1;
    }
    panel.surface = wl_compositor_create_surface(panel.compositor);
    panel.layer = zwlr_layer_shell_v1_get_layer_surface(
        panel.shell, panel.surface, NULL, ZWLR_LAYER_SHELL_V1_LAYER_TOP, "layer-panel-test");
    zwlr_layer_surface_v1_add_listener(panel.layer, &layer_listener, &panel);
    zwlr_layer_surface_v1_set_anchor(panel.layer, ZWLR_LAYER_SURFACE_V1_ANCHOR_TOP |
                                                   ZWLR_LAYER_SURFACE_V1_ANCHOR_LEFT |
                                                   ZWLR_LAYER_SURFACE_V1_ANCHOR_RIGHT);
    zwlr_layer_surface_v1_set_exclusive_zone(panel.layer, 80);
    zwlr_layer_surface_v1_set_size(panel.layer, 0, 80);
    wl_surface_commit(panel.surface);
    while (!panel.configured) {
        if (wl_display_dispatch(panel.display) < 0) return 1;
    }
    create_popup(&panel);
    /* Round trips read the xdg_surface and xdg_popup configures the compositor
     * sends after the popup's initial commit. */
    for (int i = 0; i < 4; i++) {
        if (wl_display_roundtrip(panel.display) < 0) return 1;
        usleep(100000);
    }
    xdg_popup_destroy(panel.popup);
    xdg_surface_destroy(panel.popup_xdg);
    wl_surface_destroy(panel.popup_surface);
    wl_buffer_destroy(panel.buffer);
    zwlr_layer_surface_v1_destroy(panel.layer);
    wl_surface_destroy(panel.surface);
    xdg_wm_base_destroy(panel.wm_base);
    zwlr_layer_shell_v1_destroy(panel.shell);
    wl_shm_destroy(panel.shm);
    wl_compositor_destroy(panel.compositor);
    wl_registry_destroy(panel.registry);
    wl_display_disconnect(panel.display);
    return 0;
}
