#include <sys/xattr.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int get(const char *path, const char *name) {
  ssize_t n = getxattr(path, name, NULL, 0);
  if (n < 0) {
    if (errno == ENODATA) return 3;
    perror("getxattr");
    return 1;
  }
  if (n == 0) return 0;
  char *buf = malloc((size_t)n);
  if (!buf) return 1;
  ssize_t m = getxattr(path, name, buf, (size_t)n);
  if (m < 0) {
    perror("getxattr");
    free(buf);
    return 1;
  }
  if (fwrite(buf, 1, (size_t)m, stdout) != (size_t)m) {
    free(buf);
    return 1;
  }
  free(buf);
  return 0;
}

static int set(const char *path, const char *name) {
  size_t cap = 256, len = 0;
  unsigned char *buf = malloc(cap);
  if (!buf) return 1;
  for (;;) {
    if (len == cap) {
      cap *= 2;
      unsigned char *next = realloc(buf, cap);
      if (!next) { free(buf); return 1; }
      buf = next;
    }
    size_t r = fread(buf + len, 1, cap - len, stdin);
    len += r;
    if (r == 0) break;
  }
  int rc = setxattr(path, name, buf, len, 0);
  free(buf);
  if (rc < 0) {
    perror("setxattr");
    return 1;
  }
  return 0;
}

static int remove_attr(const char *path, const char *name) {
  if (removexattr(path, name) < 0) {
    if (errno == ENODATA) return 3;
    perror("removexattr");
    return 1;
  }
  return 0;
}

int main(int argc, char **argv) {
  if (argc != 4) {
    fprintf(stderr, "usage: kwfs getxattr|setxattr|removexattr PATH NAME\n");
    return 2;
  }
  if (strcmp(argv[1], "getxattr") == 0) return get(argv[2], argv[3]);
  if (strcmp(argv[1], "setxattr") == 0) return set(argv[2], argv[3]);
  if (strcmp(argv[1], "removexattr") == 0) return remove_attr(argv[2], argv[3]);
  fprintf(stderr, "unknown command: %s\n", argv[1]);
  return 2;
}
