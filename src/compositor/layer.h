/*
 * wlr-layer-shell surfaces: clients that place themselves on an output in a
 * layer above or below the scene's windows. Screenshot overlays and panels use
 * it; the director does not place them. The compositor arranges each surface
 * from its anchors, margins and desired size, draws it in the scene's display
 * list, and routes pointer and exclusive keyboard input to it.
 *
 * Exclusive zones and popups are not arranged yet: a layer draws at its place
 * but does not reserve work area, and a popup's surface is not positioned.
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#include "core/geometry.h"
#include "compositor/server.h"

struct wlr_surface;
struct wlr_xdg_popup;
struct output;
struct layer_surface;

void layers_init(struct server *server);
void layers_finish(struct server *server);
/* Reconfigure every surface on OUTPUT after its size, scale or place changed. */
void layers_arrange(struct output *output);
/* Destroy the layer surfaces on an output that is going away. */
void layers_output_gone(struct server *server, struct output *output);

/* A surface of a mapped layer, in output-logical coordinates. */
typedef void (*layer_visit)(struct wlr_surface *surface, int x, int y,
                            struct layer_surface *layer, void *data);
/* Visit the mapped layers below the scene (background, bottom) or above it (top,
 * overlay), bottom first, and each layer's subsurfaces and popups. */
void layers_visit(struct output *output, bool above, layer_visit visit, void *data);

/* The topmost mapped layer accepting input at output-logical X, Y, with the leaf
 * surface under the point and its surface-local coordinates. */
struct layer_surface *layers_at(struct output *output, double x, double y,
                                struct wlr_surface **leaf, double *sx, double *sy);
/* The leaf surface of LAYER at output-logical X, Y, or its root surface when the
 * point is outside it (a pointer grab keeps following the layer). */
struct wlr_surface *layers_surface_at(struct layer_surface *layer, double x, double y,
                                      double *sx, double *sy);
struct box layers_box(struct layer_surface *layer);
uint64_t layers_serial(struct layer_surface *layer);

/* Keep a layer surface's popup (a menu) on the output, allowing it to extend
 * past the panel. xdg-shell's own unconstrain calls this for layer parents. */
void layers_unconstrain_popup(struct wlr_xdg_popup *popup);

/* The layer holding exclusive keyboard focus, if any, and its surface. */
struct wlr_surface *layers_keyboard_surface(struct server *server);
void layers_focus_keyboard(struct server *server, struct layer_surface *layer);
void layers_clear_keyboard(struct server *server, struct layer_surface *layer);
/* A click landed outside every layer: an on-demand keyboard focus lets go. */
void layers_clicked_outside(struct server *server);
bool layers_keyboard_on_demand(struct layer_surface *layer);
bool layers_keyboard_exclusive(struct layer_surface *layer);
