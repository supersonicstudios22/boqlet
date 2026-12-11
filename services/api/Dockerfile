# The Maven repository the build reads first. Empty here, so a plain build downloads what it needs; CI passes
# its restored cache instead (`--build-context m2=$HOME/.m2/repository`), so the deploy downloads only what is
# missing from it and doesn't depend on Maven Central answering (it rate-limits, 429).
FROM scratch AS m2

FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /workspace
COPY packages/api/openapi.yaml packages/api/openapi.yaml
COPY packages/types/schema packages/types/schema
COPY presets presets
COPY fixtures/ifc/Ifc2x3_Duplex_Architecture.ifc fixtures/ifc/Ifc2x3_Duplex_Architecture.ifc
COPY services/api services/api
RUN --mount=type=bind,from=m2,target=/root/.m2/repository,rw mvn -B -ntp -f services/api/pom.xml -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /workspace/services/api/target/boqlet-api.jar /app/boqlet-api.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/boqlet-api.jar"]
