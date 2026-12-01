package com.boqlet.api.library;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;

/**
 * Review A-43: a three-way merge of a dictionary draft (mine) with the versions published since it started
 * (theirs), against the version it started from (base). Top-level fields are compared whole; the lists of
 * `terms`, `entries` and `extractors` entry by entry (by `id`). A change on one side only is taken; the same
 * change on both sides is fine; different changes to one field or entry are a conflict, named
 * `field:<name>` or `<list>:<id>`, which a choice settles (otherwise theirs stands in the result, and the
 * caller refuses). Rule sets and the other kinds are never merged (refused as `draft_stale` instead).
 * Review D-35b adds {@link #rebasePatch}: a "Based on it" clone moved to its original's latest version.
 */
public final class DraftMerge {
    public enum Side { MINE, THEIRS }

    /** The merged document, what was taken from theirs, and the conflicts no choice settled. */
    public record Result(ObjectNode doc, SortedSet<String> taken, SortedSet<String> conflicts) {}

    private static final Set<String> KEYED = Set.of("terms", "entries", "extractors");

    private DraftMerge() {}

    public static Result merge(ObjectNode base, ObjectNode mine, ObjectNode theirs, Map<String, Side> choices) {
        var taken = new TreeSet<String>();
        var conflicts = new TreeSet<String>();
        var doc = JsonNodeFactory.instance.objectNode();
        var fields = new LinkedHashSet<String>();
        mine.fieldNames().forEachRemaining(fields::add);
        theirs.fieldNames().forEachRemaining(fields::add);
        base.fieldNames().forEachRemaining(fields::add);
        for (String field : fields) {
            JsonNode b = base.get(field), m = mine.get(field), t = theirs.get(field);
            JsonNode value;
            if (KEYED.contains(field) && keyed(b) && keyed(m) && keyed(t)) {
                value = list(field, b, m, t, choices, taken, conflicts);
            } else {
                value = pick("field:" + field, b, m, t, choices, taken, conflicts);
            }
            if (value != null) doc.set(field, value);
        }
        return new Result(doc, taken, conflicts);
    }

    private static JsonNode list(String field, JsonNode base, JsonNode mine, JsonNode theirs, Map<String, Side> choices,
                                 Set<String> taken, Set<String> conflicts) {
        if (Objects.equals(theirs, base)) return copy(mine);
        if (Objects.equals(mine, base)) {
            if (theirs != null) byId(theirs).forEach((id, entry) -> { if (!Objects.equals(entry, byId(base).get(id))) taken.add(field + ":" + id); });
            if (base != null) byId(base).keySet().forEach(id -> { if (theirs == null || !byId(theirs).containsKey(id)) taken.add(field + ":" + id); });
            return copy(theirs);
        }
        var b = byId(base);
        var m = byId(mine);
        var t = byId(theirs);
        var order = new LinkedHashSet<String>(t.keySet());
        order.addAll(m.keySet());
        var out = JsonNodeFactory.instance.arrayNode();
        for (String id : order) {
            JsonNode value = pick(field + ":" + id, b.get(id), m.get(id), t.get(id), choices, taken, conflicts);
            if (value != null) out.add(value);
        }
        // A base entry both sides removed is in neither list, so it is gone; one side's removal is decided by pick.
        return out;
    }

    /**
     * The value a {@link #merge} key names in a document (review E-36): `entries:<id>` (or another keyed list) the
     * entry with that id, `field:<name>` the field; null when absent.
     */
    public static JsonNode at(ObjectNode doc, String key) {
        int colon = key.indexOf(':');
        if (colon < 0) return null;
        String list = key.substring(0, colon), name = key.substring(colon + 1);
        if (list.equals("field")) return copy(doc.get(name));
        return KEYED.contains(list) ? copy(byId(doc.get(list)).get(name)) : null;
    }

    /** One field or entry: null means absent in the result. */
    private static JsonNode pick(String key, JsonNode base, JsonNode mine, JsonNode theirs, Map<String, Side> choices,
                                 Set<String> taken, Set<String> conflicts) {
        if (Objects.equals(mine, theirs)) return copy(mine);
        if (Objects.equals(theirs, base)) return copy(mine);
        if (Objects.equals(mine, base)) {
            taken.add(key);
            return copy(theirs);
        }
        Side choice = choices.get(key);
        if (choice == Side.MINE) return copy(mine);
        if (choice == null) conflicts.add(key);
        else taken.add(key);
        return copy(theirs);
    }

    /** One thing a "Based on it" clone changes that its original also changed since the version it extends (D-35b). */
    public record PatchConflict(String key, JsonNode mine, JsonNode base, JsonNode theirs) {}

    /** The clone's document for the original's latest version, what it gave up for theirs, and every conflict met. */
    public record PatchResult(ObjectNode doc, SortedSet<String> taken, List<PatchConflict> conflicts) {}

    private static final List<String> PATCH_LISTS = List.of("items", "derived", "manual");
    private static final List<String> PATCH_MERGED = List.of("params", "lineKeyWords", "meta", "defaults");
    private static final List<String> PATCH_WHOLE = List.of("scope", "setupSteps", "inputRequirements");

    /**
     * Review D-35b, "Rebase on version n": a rule-set patch (a "Based on it" clone) moved from the original's version
     * it extends (`base`, flattened) to its latest (`latest`, flattened). The patch states only differences, so what it
     * changes that the original left alone stays and follows the new version untouched. What it changes that the
     * original changed too is a conflict, settled by `choices[key]`, else `keep`: `MINE` keeps the clone's change,
     * `THEIRS` drops it from the patch so the original's latest shows through. Keys: `items:<id>` / `derived:<id>` /
     * `manual:<id>` (an override or addition), `remove:<id>`, `params:<name>` / `sections:<id>` (fields merged into
     * the original's: a conflict when a field the clone sets differs), `lineKeyWords:<field>`, `meta:<key>`,
     * `defaults:<key>`, and `field:scope|setupSteps|inputRequirements` (replaced whole).
     */
    public static PatchResult rebasePatch(ObjectNode patch, ObjectNode base, ObjectNode latest, Map<String, Side> choices, Side keep) {
        var doc = patch.deepCopy();
        var taken = new TreeSet<String>();
        var conflicts = new ArrayList<PatchConflict>();
        var settle = new Object() {
            // True when the clone's change goes (theirs).
            boolean theirs(String key, JsonNode mine, JsonNode b, JsonNode t) {
                conflicts.add(new PatchConflict(key, copy(mine), copy(b), copy(t)));
                if (choices.getOrDefault(key, keep) == Side.THEIRS) {
                    taken.add(key);
                    return true;
                }
                return false;
            }
        };
        for (String list : PATCH_LISTS) {
            if (!patch.path(list).isArray()) continue;
            var b = byId(base.get(list));
            var t = byId(latest.get(list));
            var out = JsonNodeFactory.instance.arrayNode();
            for (JsonNode entry : patch.get(list)) {
                String id = entry.path("id").asText();
                if (!Objects.equals(b.get(id), t.get(id)) && settle.theirs(list + ":" + id, entry, b.get(id), t.get(id))) continue;
                out.add(entry.deepCopy());
            }
            if (out.isEmpty()) doc.remove(list);
            else doc.set(list, out);
        }
        if (patch.path("remove").isArray()) {
            var out = JsonNodeFactory.instance.arrayNode();
            for (JsonNode removed : patch.get("remove")) {
                String id = removed.asText();
                JsonNode b = entryOf(base, id), t = entryOf(latest, id);
                // gone from the latest version too: both left it out, nothing to settle
                if (t != null && !Objects.equals(b, t) && settle.theirs("remove:" + id, removed, b, t)) continue;
                out.add(removed.deepCopy());
            }
            if (out.isEmpty()) doc.remove("remove");
            else doc.set("remove", out);
        }
        for (String field : PATCH_MERGED) {
            if (!patch.path(field).isObject()) continue;
            var out = JsonNodeFactory.instance.objectNode();
            patch.get(field).properties().forEach(property -> {
                String name = property.getKey();
                JsonNode mine = property.getValue();
                JsonNode b = base.path(field).get(name), t = latest.path(field).get(name);
                // a slot merges field by field into the original's; the others replace the original's value whole
                boolean differs = (field.equals("params") && mine.isObject()) ? fieldsDiffer(mine, b, t) : !Objects.equals(b, t);
                if (!(differs && settle.theirs(field + ":" + name, mine, b, t))) out.set(name, mine.deepCopy());
            });
            if (out.isEmpty() && !field.equals("params")) doc.remove(field);
            else doc.set(field, out);
        }
        // sections are a list merged by id, field by field
        if (patch.path("sections").isArray()) {
            var b = byId(base.get("sections"));
            var t = byId(latest.get("sections"));
            var out = JsonNodeFactory.instance.arrayNode();
            for (JsonNode section : patch.get("sections")) {
                String id = section.path("id").asText();
                if (fieldsDiffer(section, b.get(id), t.get(id)) && settle.theirs("sections:" + id, section, b.get(id), t.get(id))) continue;
                out.add(section.deepCopy());
            }
            if (out.isEmpty()) doc.remove("sections");
            else doc.set("sections", out);
        }
        for (String field : PATCH_WHOLE) {
            if (!patch.has(field)) continue;
            JsonNode b = base.get(field), t = latest.get(field);
            if (!Objects.equals(b, t) && settle.theirs("field:" + field, patch.get(field), b, t)) doc.remove(field);
        }
        return new PatchResult(doc, taken, conflicts);
    }

    /** A field the clone sets (other than `id`) differs between the two versions of the original, or the entry went. */
    private static boolean fieldsDiffer(JsonNode mine, JsonNode base, JsonNode latest) {
        if (base != null && latest == null) return true;
        var names = new ArrayList<String>();
        mine.fieldNames().forEachRemaining(names::add);
        for (String name : names) {
            if (name.equals("id")) continue;
            JsonNode b = base == null ? null : base.get(name), t = latest == null ? null : latest.get(name);
            if (!Objects.equals(b, t)) return true;
        }
        return false;
    }

    /** An item, calculated or manual item of a flattened rule set by id, null when it has none. */
    private static JsonNode entryOf(ObjectNode rules, String id) {
        for (String list : PATCH_LISTS) {
            JsonNode found = byId(rules.get(list)).get(id);
            if (found != null) return found;
        }
        return null;
    }

    private static boolean keyed(JsonNode list) {
        if (list == null) return true;
        if (!list.isArray()) return false;
        var seen = new HashSet<String>();
        for (JsonNode entry : list) {
            if (!entry.isObject() || !entry.path("id").isTextual() || !seen.add(entry.path("id").asText())) return false;
        }
        return true;
    }

    private static Map<String, JsonNode> byId(JsonNode list) {
        var out = new LinkedHashMap<String, JsonNode>();
        if (list != null) list.forEach(entry -> out.put(entry.path("id").asText(), entry));
        return out;
    }

    private static JsonNode copy(JsonNode node) {
        return node == null ? null : node.deepCopy();
    }

    static ArrayNode ids(Collection<String> values) {
        var out = JsonNodeFactory.instance.arrayNode();
        values.forEach(out::add);
        return out;
    }
}
