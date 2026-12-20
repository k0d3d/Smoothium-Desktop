/*
 * Consume a PipeWire node (a ScreenCast stream) and write its frames to
 * standard output, for the desktop recorder to encode.
 *
 *   smoothium-capture --target NAME|ID [--duration SECONDS]
 *
 * Each frame is a header followed by tightly packed pixels:
 *
 *   struct __attribute__((packed)) capture_header { magic, width, height, stride, format, pts_us }
 *
 * where format is a SPA_VIDEO_FORMAT_* value and pts_us is the frame's
 * monotonic timestamp in microseconds. The negotiated format is printed to
 * standard error as "capture: WIDTHxHEIGHT FORMAT" once it is known.
 */
#define _GNU_SOURCE
#include <errno.h>
#include <inttypes.h>
#include <pipewire/pipewire.h>
#include <spa/param/video/format-utils.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#define MAGIC 0x53434150u /* "SCAP" */

struct __attribute__((packed)) capture_header {
    uint32_t magic, width, height, stride, format;
    uint64_t pts_us;
};

struct capture {
    struct pw_stream *stream;
    struct spa_hook listener;
    struct pw_loop *loop;
    struct pw_context *context;
    struct pw_core *core;
    const char *target;
    int width, height, format;
    size_t stride;
    bool started, failed;
    int64_t started_us;
    uint64_t frames;
};

static int64_t now_us(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (int64_t)ts.tv_sec * 1000000 + ts.tv_nsec / 1000;
}

static bool write_all(const void *data, size_t size) {
    const uint8_t *bytes = data;
    while (size) {
        ssize_t written = write(STDOUT_FILENO, bytes, size);
        if (written < 0) {
            if (errno == EINTR) continue;
            return false;
        }
        bytes += written;
        size -= (size_t)written;
    }
    return true;
}

static void process(void *data) {
    struct capture *capture = data;
    struct pw_buffer *buffer = pw_stream_dequeue_buffer(capture->stream);
    if (!buffer) return;
    struct spa_buffer *spa = buffer->buffer;
    struct spa_data *plane = spa->n_datas ? &spa->datas[0] : NULL;
    if (plane && plane->data && plane->chunk && capture->width > 0) {
        uint32_t offset = plane->chunk->offset;
        uint32_t stride = plane->chunk->stride ? plane->chunk->stride : (uint32_t)capture->stride;
        uint32_t rows = (uint32_t)capture->height;
        uint32_t row_bytes = (uint32_t)capture->width * 4;
        struct capture_header header = {
            .magic = MAGIC,
            .width = (uint32_t)capture->width,
            .height = rows,
            .stride = row_bytes,
            .format = (uint32_t)capture->format,
            .pts_us = (uint64_t)(now_us() - capture->started_us),
        };
        /* The stream may pad rows; write each row tightly packed. */
        bool ok = write_all(&header, sizeof header);
        for (uint32_t row = 0; ok && row < rows; row++)
            ok = write_all((uint8_t *)plane->data + offset + (size_t)row * stride, row_bytes);
        if (!ok) {
            pw_stream_disconnect(capture->stream);
        } else {
            capture->frames++;
        }
    }
    pw_stream_queue_buffer(capture->stream, buffer);
}

static void param_changed(void *data, uint32_t id, const struct spa_pod *param) {
    struct capture *capture = data;
    if (!param || id != SPA_PARAM_Format) return;
    struct spa_video_info_raw info = {0};
    if (spa_format_video_raw_parse(param, &info) < 0) return;
    capture->width = (int)info.size.width;
    capture->height = (int)info.size.height;
    capture->format = (int)info.format;
    capture->stride = (size_t)info.size.width * 4;
    fprintf(stderr, "capture: %dx%d format %d\n", capture->width, capture->height,
            capture->format);
    fflush(stderr);
}

static void state_changed(void *data, enum pw_stream_state old, enum pw_stream_state state,
                          const char *error) {
    struct capture *capture = data;
    fprintf(stderr, "capture: state %s -> %s %s\n", pw_stream_state_as_string(old),
            pw_stream_state_as_string(state), error ? error : "");
    fflush(stderr);
    if (state == PW_STREAM_STATE_STREAMING && !capture->started) {
        capture->started = true;
        capture->started_us = now_us();
    }
    if (state == PW_STREAM_STATE_ERROR || state == PW_STREAM_STATE_UNCONNECTED) {
        capture->failed = true;
    }
}

static const struct pw_stream_events events = {
    PW_VERSION_STREAM_EVENTS,
    .process = process,
    .param_changed = param_changed,
    .state_changed = state_changed,
};

static bool open_stream(struct capture *capture) {
    capture->failed = false;
    capture->stream = pw_stream_new(capture->core, "Smoothium recorder", NULL);
    if (!capture->stream) return false;
    pw_stream_add_listener(capture->stream, &capture->listener, &events, capture);
    uint8_t storage[256];
    struct spa_pod_builder builder = SPA_POD_BUILDER_INIT(storage, sizeof storage);
    const struct spa_pod *format = spa_pod_builder_add_object(
        &builder, SPA_TYPE_OBJECT_Format, SPA_PARAM_EnumFormat,
        SPA_FORMAT_mediaType, SPA_POD_Id(SPA_MEDIA_TYPE_video),
        SPA_FORMAT_mediaSubtype, SPA_POD_Id(SPA_MEDIA_SUBTYPE_raw),
        SPA_FORMAT_VIDEO_format, SPA_POD_Id(SPA_VIDEO_FORMAT_RGBA));
    /* A numeric target is the portal's node id; a name goes through
     * target.object, which matches names and serials. */
    uint32_t target_id = PW_ID_ANY;
    char *end = NULL;
    unsigned long number = strtoul(capture->target, &end, 10);
    if (end && *capture->target && !*end && number <= UINT32_MAX) {
        target_id = (uint32_t)number;
    } else {
        struct spa_dict_item items[1] = {SPA_DICT_ITEM_INIT(PW_KEY_TARGET_OBJECT, capture->target)};
        pw_stream_update_properties(capture->stream, &SPA_DICT_INIT(items, 1));
    }
    return pw_stream_connect(capture->stream, PW_DIRECTION_INPUT, target_id,
                             PW_STREAM_FLAG_AUTOCONNECT | PW_STREAM_FLAG_MAP_BUFFERS, &format, 1) >= 0;
}

static void close_stream(struct capture *capture) {
    if (!capture->stream) return;
    pw_stream_destroy(capture->stream);
    capture->stream = NULL;
    spa_hook_remove(&capture->listener);
}

int main(int argc, char **argv) {
    const char *target = NULL;
    double duration = 0;
    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "--target") && i + 1 < argc) target = argv[++i];
        else if (!strcmp(argv[i], "--duration") && i + 1 < argc) duration = atof(argv[++i]);
        else {
            fprintf(stderr, "usage: %s --target NAME|ID [--duration SECONDS]\n", argv[0]);
            return 2;
        }
    }
    if (!target) {
        fprintf(stderr, "usage: %s --target NAME|ID [--duration SECONDS]\n", argv[0]);
        return 2;
    }
    pw_init(NULL, NULL);
    struct capture capture = {.target = target};
    capture.loop = pw_loop_new(NULL);
    capture.context = pw_context_new(capture.loop, NULL, 0);
    capture.core = pw_context_connect(capture.context, NULL, 0);
    if (!capture.core) {
        fprintf(stderr, "capture: no PipeWire\n");
        return 1;
    }
    /* The share's node may appear a moment after the portal answers, and a
     * reconnect after the client goes away keeps a recording alive. */
    int64_t wait_deadline = now_us() + 15 * 1000000;
    while (!capture.frames) {
        if (!open_stream(&capture)) {
            fprintf(stderr, "capture: could not connect to %s\n", target);
            break;
        }
        int64_t deadline = 0;
        while (true) {
            pw_loop_iterate(capture.loop, 20);
            if (capture.failed) break;
            if (capture.started && duration > 0 && !deadline)
                deadline = capture.started_us + (int64_t)(duration * 1000000);
            if (deadline && now_us() >= deadline) break;
            if (!capture.started && now_us() >= wait_deadline) {
                capture.failed = true;
                break;
            }
        }
        bool reached = deadline && now_us() >= deadline;
        close_stream(&capture);
        if (duration > 0 ? reached : capture.frames > 0) break;
        if (now_us() >= wait_deadline) {
            fprintf(stderr, "capture: gave up waiting for %s\n", target);
            break;
        }
        usleep(200000);
        capture.failed = false;
    }
    fprintf(stderr, "capture: %" PRIu64 " frames\n", capture.frames);
    pw_context_destroy(capture.context);
    pw_loop_destroy(capture.loop);
    pw_deinit();
    return capture.frames ? 0 : 1;
}
