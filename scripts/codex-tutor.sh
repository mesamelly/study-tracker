#!/bin/sh
# Preserve local authentication but exclude unrelated plugins, hooks, MCP servers and rules.
if [ "$1" = "exec" ]; then shift; fi
exec "${CODEX_PATH:-codex}" exec --ignore-user-config --ignore-rules "$@"
