package com.boqlet.api.boq;

import com.boqlet.api.db.Lenient;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * The buildingSMART Data Dictionary's public text search (review D-06b): `GET {base}/api/TextSearch/v2`, open,
 * no account. Only the name is sent. Classes come back in bSDD's own order, each with its dictionary's name.
 * The production API answers in PascalCase and its published contract in camelCase, so fields are read
 * case-insensitively. A failure is an exception: the caller reports the source `unavailable`.
 */
public interface BsddSearch {
    /** A bSDD class as the engine's `name-proposals` op takes it. */
    record BsddClass(String name, String code, String uri, String dictionary, List<String> relatedIfcEntityNames) {}

    List<BsddClass> classes(String name) throws IOException, InterruptedException;

    @Component
    class Http implements BsddSearch {
        private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        private final ObjectMapper json;
        private final String base;

        Http(ObjectMapper json, @Value("${BOQLET_BSDD_URL:https://api.bsdd.buildingsmart.org}") String base) {
            this.json = json;
            this.base = base.replaceAll("/+$", "");
        }

        @Override
        public List<BsddClass> classes(String name) throws IOException, InterruptedException {
            String query = "SearchText=" + URLEncoder.encode(name, StandardCharsets.UTF_8) + "&TypeFilter=Class&Limit=20";
            var request = HttpRequest.newBuilder(URI.create(base + "/api/TextSearch/v2?" + query))
                    .timeout(Duration.ofSeconds(8)).header("Accept", "application/json")
                    // bSDD asks clients to name themselves ("application/version").
                    .header("User-Agent", "boqlet/1.0").GET().build();
            var response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw new IOException("bSDD answered " + response.statusCode());
            try {
                return parse(json.readTree(response.body()));
            } catch (tools.jackson.core.JacksonException unreadable) {
                throw new IOException(unreadable);
            }
        }

        static List<BsddClass> parse(JsonNode body) {
            Map<String, String> dictionaries = new HashMap<>();
            for (JsonNode d : field(body, "dictionaries")) dictionaries.put(text(d, "uri"), text(d, "name"));
            var out = new ArrayList<BsddClass>();
            for (JsonNode c : field(body, "classes")) {
                String uri = text(c, "uri");
                String name = text(c, "name");
                if (uri == null || name == null) continue;
                var related = new ArrayList<String>();
                for (JsonNode r : field(c, "relatedIfcEntityNames")) if (r.isString()) related.add(Lenient.text(r));
                out.add(new BsddClass(name, text(c, "code"), uri, dictionaries.get(text(c, "dictionaryUri")), related));
            }
            return out;
        }

        private static JsonNode field(JsonNode node, String name) {
            var it = node.properties().iterator();
            while (it.hasNext()) {
                var entry = it.next();
                if (entry.getKey().toLowerCase(Locale.ROOT).equals(name.toLowerCase(Locale.ROOT))) return entry.getValue();
            }
            return tools.jackson.databind.node.MissingNode.getInstance();
        }

        private static String text(JsonNode node, String name) {
            JsonNode value = field(node, name);
            return value.isString() && !Lenient.text(value).isBlank() ? Lenient.text(value) : null;
        }
    }
}
