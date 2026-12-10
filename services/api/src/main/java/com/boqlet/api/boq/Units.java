package com.boqlet.api.boq;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.ObjectMapper;

/**
 * The unit registry (review A-28): the units a BoQ line or a manual line may be stated in. One list for the engine,
 * the app and Java: `packages/types/src/units.ts`, which `npm run codegen` writes into the types' JSON Schema
 * (`RegisteredUnit`); the build puts that schema on the classpath and this reads it, so there is no second list here.
 */
final class Units {
    private static final List<String> REGISTERED = read();

    private Units() {}

    /** The registry's unit ids, in its order (nr, item, sum, h, mm, …). */
    static List<String> registered() {
        return REGISTERED;
    }

    /** `unit` when the registry has it; else `400 invalid_unit` naming the units it has (QA BUG-031). */
    static String require(String unit) {
        if (REGISTERED.contains(unit)) return unit;
        throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_unit",
                "The unit is one of " + String.join(", ", REGISTERED) + ".", Map.of("allowed", REGISTERED));
    }

    private static List<String> read() {
        try (InputStream schema = Units.class.getResourceAsStream("/contract-types/manual-item.schema.json")) {
            var units = new ArrayList<String>();
            Lenient.mapper().readTree(schema).path("definitions").path("RegisteredUnit").path("enum").forEach(unit -> units.add(Lenient.text(unit)));
            if (units.isEmpty()) throw new IllegalStateException("The types' schema has no RegisteredUnit.");
            return List.copyOf(units);
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        } catch (tools.jackson.core.JacksonException failure) {
            throw new UncheckedIOException(new IOException(failure));
        }
    }
}
