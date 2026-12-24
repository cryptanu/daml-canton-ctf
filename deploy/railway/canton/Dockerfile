# Canton 3.4.10 open-source sandbox plus its Postgres, in one container.
# Build context: repo root. The release matches daml.yaml sdk-version 3.4.10.
#
# Both processes share a container so that their constant chatter stays on
# localhost: Railway only puts a service to sleep after 5 minutes without
# outbound traffic, and a separate database would keep both awake forever.
# With POSTGRES_HOST set, the embedded Postgres is not started (old layout).
FROM eclipse-temurin:17-jre AS jre

FROM eclipse-temurin:17-jre AS canton-dist
ARG CANTON_VERSION=3.4.10
# sha256 of the release download. Change it together with CANTON_VERSION.
ARG CANTON_SHA256=9a75f1e08226fe78a45cc00a64c9e550e4c221f2a64828b655b085b12721350b
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
 && mkdir -p /canton \
 && curl -fsSL -o /tmp/canton.tar.gz "https://github.com/digital-asset/canton/releases/download/v${CANTON_VERSION}/canton-open-source-${CANTON_VERSION}.tar.gz" \
 && echo "${CANTON_SHA256}  /tmp/canton.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/canton.tar.gz -C /canton --strip-components=1 \
 && rm /tmp/canton.tar.gz

# Same base as deploy/railway/postgres, so an existing data volume opens
# unchanged (same major version, same glibc collations, same uid).
FROM postgres:16
COPY --from=jre /opt/java/openjdk /opt/java/openjdk
COPY --from=canton-dist /canton /opt/canton
COPY deploy/railway/postgres/init.sql /docker-entrypoint-initdb.d/01-init.sql
COPY deploy/railway/canton/storage.conf /config/storage.conf
COPY deploy/railway/canton/entrypoint.sh deploy/railway/canton/build-class-archive.sh /
RUN chmod +x /entrypoint.sh /build-class-archive.sh
ENV JAVA_HOME=/opt/java/openjdk PATH="/opt/java/openjdk/bin:${PATH}" \
    PGDATA=/var/lib/postgresql/data/pgdata \
    JAVA_OPTS="-Xmx2g" POSTGRES_PORT=5432 POSTGRES_USER=canton
# Makes later starts faster; see the script. Never fails the build.
RUN /build-class-archive.sh
EXPOSE 7575
ENTRYPOINT ["/entrypoint.sh"]
CMD []
