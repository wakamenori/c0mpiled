# Zone 1 Isolated Sandbox Container
# Includes Node.js 22, pnpm, git, GitHub CLI, Claude Code CLI, and native pstack (poteto-mode).
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    git curl ca-certificates gnupg jq bash \
  && mkdir -p -m 755 /etc/apt/keyrings \
  && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
       -o /etc/apt/keyrings/githubcli-archive-keyring.gpg \
  && chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg \
  && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
       > /etc/apt/sources.list.d/github-cli.list \
  && apt-get update && apt-get install -y --no-install-recommends gh \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g pnpm@10.4.1 @anthropic-ai/claude-code

# Sparse-checkout native pstack (poteto-mode skills, playbooks, docs) directly from cursor/plugins
ARG PSTACK_REF=main
ENV PSTACK_ROOT=/opt/pstack
RUN git clone --depth 1 --filter=blob:none --sparse https://github.com/cursor/plugins.git /tmp/plugins \
  && git -C /tmp/plugins fetch --depth 1 origin "${PSTACK_REF}" \
  && git -C /tmp/plugins sparse-checkout set pstack \
  && mv /tmp/plugins/pstack /opt/pstack \
  && rm -rf /tmp/plugins

# Container HTTP runner (run as non-root `node` so Claude Code allows --dangerously-skip-permissions)
WORKDIR /runner
COPY container-runner/server.mjs /runner/server.mjs
RUN chown -R node:node /runner /opt/pstack \
  && mkdir -p /home/node/.claude \
  && chown -R node:node /home/node

USER node
EXPOSE 8080
CMD ["node", "/runner/server.mjs"]
