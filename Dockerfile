# Kar Paid-on-Proof — the whole flow in one container.
#   docker build -t kar-paid-on-proof .
#   docker run --rm kar-paid-on-proof                                  # local Shanghai EVM: no keys, no funds, no network
#   docker run --rm -v "$PWD/runs:/app/runs" --env-file .env.aevum kar-paid-on-proof --network aevum   # Aevum, TEST keys; the volume keeps runs/
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY artifacts ./artifacts
COPY contracts ./contracts
COPY fixtures ./fixtures
COPY lib ./lib
COPY sdk ./sdk
COPY tools ./tools
COPY flow.mjs ./
# the audit trail is written to /app/runs; the image runs as the unprivileged node user
RUN mkdir -p /app/runs && chown node:node /app/runs
USER node
ENTRYPOINT ["node", "flow.mjs"]
CMD ["--network", "local"]
