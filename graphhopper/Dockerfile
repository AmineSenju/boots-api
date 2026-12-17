FROM eclipse-temurin:25-jre-noble

ARG GRAPHHOPPER_VERSION=11.1
RUN sed -i 's|http://|https://|g' /etc/apt/sources.list.d/ubuntu.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 10001 --create-home graphhopper \
    && mkdir -p /opt/graphhopper /data \
    && curl --fail --location --retry 3 \
       "https://repo.maven.apache.org/maven2/com/graphhopper/graphhopper-web/${GRAPHHOPPER_VERSION}/graphhopper-web-${GRAPHHOPPER_VERSION}.jar" \
       --output /opt/graphhopper/graphhopper.jar \
    && chown graphhopper:graphhopper /data

COPY config.yml /opt/graphhopper/config.yml
COPY terrestrial.json /opt/graphhopper/custom_models/terrestrial.json
COPY --chmod=755 entrypoint.sh /opt/graphhopper/entrypoint.sh
USER graphhopper
WORKDIR /data
EXPOSE 8989
ENTRYPOINT ["/opt/graphhopper/entrypoint.sh"]
