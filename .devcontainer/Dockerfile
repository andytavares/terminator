# The Environment image. It has the tools CI's e2e job uses (.github/workflows/ci.yml).
# Keep NODE_VERSION equal to .nvmrc. Keep PLAYWRIGHT_VERSION equal to @playwright/test in package-lock.json.
FROM ubuntu:24.04@sha256:168a88cc61bdd95c8f871e3903d4e0a525e340c2b28a70dadd6d1503ecc7c391

ARG NODE_VERSION=24.21.0
ARG PLAYWRIGHT_VERSION=1.65.1

ENV DEBIAN_FRONTEND=noninteractive \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

# CI installs xvfb and zsh. The Environment firewall needs nft. Native npm modules need build tools.
# Electron links GTK 3, which Playwright's Chromium libraries do not include.
RUN apt-get update -qq \
 && apt-get install -y -qq --no-install-recommends \
      ca-certificates curl xz-utils git zsh xvfb nftables build-essential python3 libgtk-3-0t64 \
 && rm -rf /var/lib/apt/lists/*

# Node at the exact .nvmrc version, checked against the checksum the release publishes.
RUN set -eu; \
    arch="$(dpkg --print-architecture)"; \
    case "$arch" in arm64) node_arch=arm64 ;; amd64) node_arch=x64 ;; *) exit 1 ;; esac; \
    base="https://nodejs.org/dist/v${NODE_VERSION}"; \
    file="node-v${NODE_VERSION}-linux-${node_arch}.tar.xz"; \
    curl -fsSLO "${base}/${file}"; \
    curl -fsSL "${base}/SHASUMS256.txt" | grep " ${file}\$" | sha256sum -c -; \
    tar -xJf "${file}" -C /usr/local --strip-components=1; \
    rm "${file}"

# Playwright's own installer picks the system libraries for this Ubuntu release.
RUN npm install --global "@playwright/test@${PLAYWRIGHT_VERSION}" \
 && playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /workspace
