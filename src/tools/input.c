/*
 * smoothium-input: the remote-input endpoint behind the session's ydotool and
 * wtype command names.
 *
 * GSConnect's Mousepad plugin (the KDE Connect Remote Input screen) injects
 * through those commands when it is not running under GNOME Shell. They are
 * symlinks to this executable. The CLI parses the small subset GSConnect uses
 * and forwards it to a per-session daemon, which drives Smoothium through the
 * trusted smoothium-drive virtual input client. Ordinary Wayland clients still
 * do not see virtual pointer or keyboard globals.
 *
 * Daemon wire format, one line per client invocation, separated by ';':
 *   m DX DY        relative pointer motion
 *   b CODE STATE   pointer button, evdev code
 *   c INDEX        pointer click: 0 left, 1 right, 2 middle
 *   s DX DY        scroll
 *   k CODE STATE   key, evdev code
 *   t HEX          type UTF-8 bytes, hex encoded
 */
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/input-event-codes.h>
#include <poll.h>
#include <signal.h>
#include <stdarg.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#include <wayland-client.h>

static struct wl_display *display;
static FILE *drive_in;
static pid_t drive_pid = -1;

static void sleep_ms(int ms) {
    struct timespec ts = {ms / 1000, (long)(ms % 1000) * 1000000};
    nanosleep(&ts, NULL);
}

static bool find_drive(char *path, size_t size) {
    const char *env = getenv("SMOOTHIUM_DRIVE");
    if (env && *env && access(env, X_OK) == 0) {
        snprintf(path, size, "%s", env);
        return true;
    }
    char self[4096], resolved[4096];
    ssize_t length = readlink("/proc/self/exe", self, sizeof(self) - 1);
    if (length > 0) {
        self[length] = '\0';
        if (realpath(self, resolved)) {
            char *slash = strrchr(resolved, '/');
            if (slash) {
                *slash = '\0';
                int written = snprintf(path, size, "%s/smoothium-drive", resolved);
                if (written >= 0 && (size_t)written < size && access(path, X_OK) == 0) return true;
            }
        }
    }
    const char *root = getenv("SMOOTHIUM_ROOT");
    if (root && *root) {
        snprintf(path, size, "%s/build/meson/smoothium-drive", root);
        if (access(path, X_OK) == 0) return true;
    }
    snprintf(path, size, "%s", "build/meson/smoothium-drive");
    return access(path, X_OK) == 0;
}

static bool spawn_drive(void) {
    if (drive_in) {
        fclose(drive_in);
        drive_in = NULL;
    }
    if (drive_pid > 0) {
        kill(drive_pid, SIGTERM);
        waitpid(drive_pid, NULL, 0);
        drive_pid = -1;
    }
    char path[4096];
    if (!find_drive(path, sizeof(path))) return false;
    int fds[2];
    if (pipe2(fds, O_CLOEXEC) < 0) return false;
    pid_t pid = fork();
    if (pid < 0) {
        close(fds[0]);
        close(fds[1]);
        return false;
    }
    if (pid == 0) {
        dup2(fds[0], STDIN_FILENO);
        close(fds[0]);
        close(fds[1]);
        int nullfd = open("/dev/null", O_WRONLY);
        if (nullfd >= 0) {
            dup2(nullfd, STDOUT_FILENO);
            dup2(nullfd, STDERR_FILENO);
            if (nullfd > 2) close(nullfd);
        }
        execl(path, path, NULL);
        _exit(1);
    }
    close(fds[0]);
    drive_pid = pid;
    drive_in = fdopen(fds[1], "w");
    if (!drive_in) {
        close(fds[1]);
        kill(drive_pid, SIGTERM);
        waitpid(drive_pid, NULL, 0);
        drive_pid = -1;
        return false;
    }
    return true;
}

static bool drive_ready(void) {
    if (drive_pid > 0) {
        int status;
        pid_t ended = waitpid(drive_pid, &status, WNOHANG);
        if (ended == drive_pid || (ended < 0 && errno == ECHILD)) {
            if (drive_in) {
                fclose(drive_in);
                drive_in = NULL;
            }
            drive_pid = -1;
        }
    }
    return drive_in || spawn_drive();
}

static void drive_line(const char *format, ...) {
    if (!drive_ready()) return;
    va_list args;
    va_start(args, format);
    vfprintf(drive_in, format, args);
    va_end(args);
    fputc('\n', drive_in);
}

static int hex_value(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static void drive_type_hex(const char *hex) {
    size_t length = strlen(hex), count = 0;
    unsigned char *bytes = calloc(length / 2 + 1, 1);
    if (!bytes) return;
    for (size_t i = 0; i + 1 < length; i += 2) {
        int hi = hex_value(hex[i]), lo = hex_value(hex[i + 1]);
        if (hi < 0 || lo < 0) break;
        unsigned char c = (unsigned char)((hi << 4) | lo);
        if (c) bytes[count++] = c;
    }
    if (!drive_ready()) {
        free(bytes);
        return;
    }
    size_t start = 0;
    for (size_t i = 0; i <= count; i++) {
        bool newline = i < count && bytes[i] == '\n';
        bool finish = i == count || newline || (i < count && bytes[i] == '\r');
        if (!finish) continue;
        if (i > start) {
            fputs("type ", drive_in);
            fwrite(bytes + start, 1, i - start, drive_in);
            fputc('\n', drive_in);
        }
        if (newline) fputs("rawkey 28 1\nrawkey 28 0\n", drive_in);
        start = i + 1;
    }
    fflush(drive_in);
    free(bytes);
}

static uint32_t pointer_button(int index) {
    switch (index) {
    case 0: return BTN_LEFT;
    case 1: return BTN_RIGHT;
    case 2: return BTN_MIDDLE;
    default: return 0;
    }
}

static void process_line(char *line) {
    char *save = NULL;
    for (char *item = strtok_r(line, ";\r\n", &save); item;
         item = strtok_r(NULL, ";\r\n", &save)) {
        char kind = 0;
        if (sscanf(item, " %c", &kind) != 1) continue;
        if (kind == 'm') {
            double dx, dy;
            if (sscanf(item, " m %lf %lf", &dx, &dy) == 2)
                drive_line("rel %.6g %.6g", dx, dy);
        } else if (kind == 'b') {
            unsigned code, pressed;
            if (sscanf(item, " b %u %u", &code, &pressed) == 2)
                drive_line("rawbutton %u %u", code, pressed ? 1 : 0);
        } else if (kind == 'c') {
            int index;
            if (sscanf(item, " c %d", &index) == 1) {
                uint32_t code = pointer_button(index);
                if (code) drive_line("click %u", code);
            }
        } else if (kind == 's') {
            double dx, dy;
            if (sscanf(item, " s %lf %lf", &dx, &dy) == 2)
                drive_line("scroll %.6g %.6g", dx * 3.0, dy * 3.0);
        } else if (kind == 'k') {
            unsigned code, pressed;
            if (sscanf(item, " k %u %u", &code, &pressed) == 2)
                drive_line("rawkey %u %u", code, pressed ? 1 : 0);
        } else if (kind == 't') {
            char hex[32768];
            if (sscanf(item, " t %32767s", hex) == 1) {
                /* Flush earlier commands before writing a type run directly. */
                if (drive_in) fflush(drive_in);
                drive_type_hex(hex);
            }
        }
    }
    if (drive_in) fflush(drive_in);
}

static int socket_path(char *path, size_t size) {
    const char *runtime = getenv("XDG_RUNTIME_DIR");
    if (!runtime || !*runtime) return -1;
    return snprintf(path, size, "%s/smoothium-input.sock", runtime) >= (int)size ? -1 : 0;
}

static int lock_path(char *path, size_t size) {
    const char *runtime = getenv("XDG_RUNTIME_DIR");
    if (!runtime || !*runtime) return -1;
    return snprintf(path, size, "%s/smoothium-input.lock", runtime) >= (int)size ? -1 : 0;
}

static int listener = -1;
static int lock_fd = -1;
static char sock_path[256];

static int start_listener(void) {
    char lock_file[256];
    if (socket_path(sock_path, sizeof(sock_path)) < 0 ||
        lock_path(lock_file, sizeof(lock_file)) < 0)
        return -1;
    lock_fd = open(lock_file, O_CREAT | O_RDWR | O_CLOEXEC, 0600);
    if (lock_fd < 0) return -1;
    if (flock(lock_fd, LOCK_EX | LOCK_NB) < 0) {
        close(lock_fd);
        lock_fd = -1;
        return 1; /* another daemon owns it */
    }
    unlink(sock_path);
    listener = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (listener < 0) return -1;
    struct sockaddr_un addr = {.sun_family = AF_UNIX};
    if (strlen(sock_path) >= sizeof(addr.sun_path)) return -1;
    strcpy(addr.sun_path, sock_path);
    if (bind(listener, (struct sockaddr *)&addr, sizeof(addr)) < 0 ||
        chmod(sock_path, 0600) < 0 || listen(listener, 8) < 0)
        return -1;
    return 0;
}

static void close_daemon(void) {
    if (drive_in) fclose(drive_in);
    drive_in = NULL;
    if (drive_pid > 0) {
        kill(drive_pid, SIGTERM);
        waitpid(drive_pid, NULL, 0);
        drive_pid = -1;
    }
    if (display) wl_display_disconnect(display);
    display = NULL;
    if (listener >= 0) close(listener);
    listener = -1;
    if (sock_path[0]) unlink(sock_path);
    if (lock_fd >= 0) close(lock_fd);
    lock_fd = -1;
}

static int daemon_main(void) {
    signal(SIGPIPE, SIG_IGN);
    int status = start_listener();
    if (status == 1) return 0;
    if (status < 0) return 1;
    /* A regular Wayland connection only watches the compositor lifetime. */
    display = wl_display_connect(NULL);
    if (!display) {
        close_daemon();
        return 1;
    }
    spawn_drive();
    while (true) {
        wl_display_flush(display);
        struct pollfd fds[] = {
            {.fd = wl_display_get_fd(display), .events = POLLIN},
            {.fd = listener, .events = POLLIN},
        };
        int ready = poll(fds, 2, -1);
        if (ready < 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (fds[0].revents & (POLLIN | POLLERR | POLLHUP)) {
            if (wl_display_dispatch(display) < 0) break;
        }
        if (fds[1].revents & POLLIN) {
            int client = accept4(listener, NULL, NULL, SOCK_CLOEXEC);
            if (client < 0) continue;
            char buffer[65536];
            size_t used = 0;
            while (used + 1 < sizeof(buffer)) {
                ssize_t count = read(client, buffer + used, sizeof(buffer) - 1 - used);
                if (count <= 0) break;
                used += (size_t)count;
            }
            close(client);
            if (!used) continue;
            buffer[used] = '\0';
            process_line(buffer);
        }
    }
    close_daemon();
    return 0;
}

static int connect_daemon(void) {
    if (socket_path(sock_path, sizeof(sock_path)) < 0) return -1;
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd < 0) return -1;
    struct sockaddr_un addr = {.sun_family = AF_UNIX};
    if (strlen(sock_path) >= sizeof(addr.sun_path)) {
        close(fd);
        return -1;
    }
    strcpy(addr.sun_path, sock_path);
    if (connect(fd, (struct sockaddr *)&addr, sizeof(addr)) < 0) {
        close(fd);
        return -1;
    }
    return fd;
}

static void spawn_daemon(void) {
    char self[4096];
    ssize_t length = readlink("/proc/self/exe", self, sizeof(self) - 1);
    if (length <= 0) return;
    self[length] = '\0';
    pid_t pid = fork();
    if (pid != 0) return;
    setsid();
    int nullfd = open("/dev/null", O_RDWR);
    if (nullfd >= 0) {
        dup2(nullfd, STDIN_FILENO);
        dup2(nullfd, STDOUT_FILENO);
        dup2(nullfd, STDERR_FILENO);
        if (nullfd > 2) close(nullfd);
    }
    char *argv[] = {self, "--daemon", NULL};
    execv(self, argv);
    _exit(1);
}

static int send_line(const char *line) {
    for (int attempt = 0; attempt < 2; attempt++) {
        int fd = connect_daemon();
        if (fd < 0) {
            spawn_daemon();
            for (int i = 0; i < 400; i++) {
                fd = connect_daemon();
                if (fd >= 0) break;
                sleep_ms(5);
            }
        }
        if (fd < 0) return 1;
        size_t length = strlen(line);
        ssize_t written = write(fd, line, length);
        close(fd);
        if (written == (ssize_t)length) return 0;
    }
    return 1;
}

struct buffer {
    char *text;
    size_t length, capacity;
};

static void appendf(struct buffer *buffer, const char *format, ...) {
    va_list args;
    va_start(args, format);
    int needed = vsnprintf(NULL, 0, format, args);
    va_end(args);
    if (needed < 0) return;
    if (buffer->length + (size_t)needed + 1 > buffer->capacity) {
        size_t capacity = buffer->capacity ? buffer->capacity : 1024;
        while (capacity < buffer->length + (size_t)needed + 1) capacity *= 2;
        char *next = realloc(buffer->text, capacity);
        if (!next) return;
        buffer->text = next;
        buffer->capacity = capacity;
    }
    va_start(args, format);
    vsnprintf(buffer->text + buffer->length, buffer->capacity - buffer->length, format, args);
    va_end(args);
    buffer->length += (size_t)needed;
}

static void append_hex(struct buffer *buffer, const char *text) {
    appendf(buffer, "t ");
    for (const unsigned char *at = (const unsigned char *)text; *at; at++)
        appendf(buffer, "%02x", *at);
    appendf(buffer, ";");
}

static bool ydotool_command(const char *arg) {
    return !strcmp(arg, "mousemove") || !strcmp(arg, "click") || !strcmp(arg, "key") ||
           !strcmp(arg, "type");
}

static int ydotool_main(int argc, char **argv) {
    struct buffer buffer = {0};
    int i = 1;
    while (i < argc) {
        const char *command = argv[i++];
        if (!strcmp(command, "mousemove")) {
            bool wheel = false;
            while (i < argc) {
                if (!strcmp(argv[i], "--")) {
                    i++;
                    break;
                }
                if (!strcmp(argv[i], "-w")) {
                    wheel = true;
                    i++;
                    continue;
                }
                break;
            }
            if (i + 1 >= argc) goto bad;
            char *endx = NULL, *endy = NULL;
            double dx = strtod(argv[i++], &endx);
            double dy = strtod(argv[i++], &endy);
            if (!endx || *endx || !endy || *endy) goto bad;
            appendf(&buffer, "%c %.6g %.6g;", wheel ? 's' : 'm', dx, dy);
        } else if (!strcmp(command, "click")) {
            int count = 0;
            while (i < argc && !ydotool_command(argv[i])) {
                char *end = NULL;
                unsigned long spec = strtoul(argv[i++], &end, 0);
                if (!end || *end) goto bad;
                int button = (int)(spec & 0x3f);
                bool down = (spec & 0x40) != 0, up = (spec & 0x80) != 0;
                if (button != 0 && button != 1 && button != 2) goto bad;
                if (down && up) appendf(&buffer, "c %d;", button);
                else {
                    if (down) appendf(&buffer, "b %u 1;", pointer_button(button));
                    if (up) appendf(&buffer, "b %u 0;", pointer_button(button));
                }
                count++;
            }
            if (!count) goto bad;
        } else if (!strcmp(command, "key")) {
            int count = 0;
            while (i < argc && !ydotool_command(argv[i])) {
                const char *token = argv[i++];
                char *end = NULL;
                long code = strtol(token, &end, 10);
                int pressed = 1;
                if (end && *end == ':') {
                    char *state_end = NULL;
                    pressed = (int)strtol(end + 1, &state_end, 10);
                    if (!state_end || *state_end) goto bad;
                } else if (!end || *end) goto bad;
                if (code < 0 || pressed < 0) goto bad;
                appendf(&buffer, "k %ld %d;", code, pressed ? 1 : 0);
                count++;
            }
            if (!count) goto bad;
        } else if (!strcmp(command, "type")) {
            if (i < argc && !strcmp(argv[i], "--")) i++;
            if (i >= argc) goto bad;
            append_hex(&buffer, argv[i++]);
        } else {
            goto bad;
        }
    }
    int status = buffer.length ? send_line(buffer.text) : 0;
    free(buffer.text);
    return status;
bad:
    free(buffer.text);
    return 1;
}

static int wtype_main(int argc, char **argv) {
    struct buffer buffer = {0};
    int i = 1;
    if (i < argc && !strcmp(argv[i], "--")) i++;
    if (i >= argc) return 0;
    if (i + 1 == argc && !strcmp(argv[i], "-")) {
        char input[8192];
        size_t used = fread(input, 1, sizeof(input) - 1, stdin);
        input[used] = '\0';
        append_hex(&buffer, input);
    } else {
        for (; i < argc; i++) append_hex(&buffer, argv[i]);
    }
    int status = buffer.length ? send_line(buffer.text) : 0;
    free(buffer.text);
    return status;
}

int main(int argc, char **argv) {
    if (argc > 1 && !strcmp(argv[1], "--daemon")) return daemon_main();
    const char *program = strrchr(argv[0], '/');
    program = program ? program + 1 : argv[0];
    if (argc > 1 && !strcmp(argv[1], "--ydotool")) {
        argv++;
        argc--;
        return ydotool_main(argc, argv);
    }
    if (argc > 1 && !strcmp(argv[1], "--wtype")) {
        argv++;
        argc--;
        return wtype_main(argc, argv);
    }
    if (!strcmp(program, "wtype")) return wtype_main(argc, argv);
    return ydotool_main(argc, argv);
}
