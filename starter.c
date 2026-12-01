#define _POSIX_C_SOURCE 200809L
#include <stdio.h>
#include <stdlib.h>

int main(void)
{
    char *line = NULL;
    size_t capacity = 0;

    /* TODO: write and flush the prompt before reading. */
    (void)getline(&line, &capacity, stdin);

    free(line);
    return 0;
}
