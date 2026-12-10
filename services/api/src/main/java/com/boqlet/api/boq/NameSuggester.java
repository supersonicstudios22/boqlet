package com.boqlet.api.boq;

import com.boqlet.api.db.Lenient;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * The name suggester (review D-07): a provider-agnostic service the platform operator runs and configures
 * (`BOQLET_NAME_SUGGESTER_URL`, optionally `BOQLET_NAME_SUGGESTER_TOKEN`), in front of whatever model they
 * choose. boqlet sends the name, its field and category and the project's term list (ids and labels), and
 * takes back up to a few suggestions with a confidence and a reason. Nothing else about the project is sent.
 * Not configured: `configured()` is false and nothing is called.
 *
 * <p>Request: `POST {url}` `{"name", "field", "category", "terms": [{"id", "label"}]}`. Answer:
 * `{"suggestions": [{"term", "confidence"?, "reason"?}]}`. The engine keeps only known terms of the category.
 */
public interface NameSuggester {
    record Term(String id, String label) {}

    record Suggestion(String term, Double confidence, String reason) {}

    boolean configured();

    List<Suggestion> suggest(String name, String field, String category, List<Term> terms) throws IOException, InterruptedException;

    @Component
    class Http implements NameSuggester {
        private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        private final ObjectMapper json;
        private final String url;
        private final String token;

        Http(ObjectMapper json, @Value("${BOQLET_NAME_SUGGESTER_URL:}") String url,
             @Value("${BOQLET_NAME_SUGGESTER_TOKEN:}") String token) {
            this.json = json;
            this.url = url.strip();
            this.token = token.strip();
        }

        @Override
        public boolean configured() { return !url.isEmpty(); }

        @Override
        public List<Suggestion> suggest(String name, String field, String category, List<Term> terms)
                throws IOException, InterruptedException {
            if (!configured()) return List.of();
            String body;
            try {
                body = json.writeValueAsString(Map.of("name", name, "field", field, "category", category, "terms", terms));
            } catch (tools.jackson.core.JacksonException unwritable) {
                throw new IOException(unwritable);
            }
            var request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15))
                    .header("Content-Type", "application/json").header("Accept", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body));
            if (!token.isEmpty()) request.header("Authorization", "Bearer " + token);
            var response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw new IOException("the name suggester answered " + response.statusCode());
            var out = new ArrayList<Suggestion>();
            JsonNode answer;
            try {
                answer = json.readTree(response.body());
            } catch (tools.jackson.core.JacksonException unreadable) {
                throw new IOException(unreadable);
            }
            for (JsonNode s : answer.path("suggestions")) {
                if (!s.path("term").isString()) continue;
                out.add(new Suggestion(Lenient.text(s.path("term")), s.path("confidence").isNumber() ? Lenient.asDouble(s.path("confidence")) : null,
                        s.path("reason").isString() ? Lenient.text(s.path("reason")) : null));
                if (out.size() == 10) break;
            }
            return out;
        }
    }
}
