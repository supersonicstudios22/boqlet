package com.boqlet.api.db;

import java.io.IOException;
import java.io.OutputStream;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.util.Base64;
import tools.jackson.core.StreamReadConstraints;
import tools.jackson.core.StreamWriteConstraints;
import tools.jackson.core.exc.JacksonIOException;
import tools.jackson.core.json.JsonFactory;
import tools.jackson.core.json.JsonWriteFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.cfg.ConstructorDetector;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.POJONode;

/**
 * A JSON node's value read the way Jackson 2 read it (D325). Jackson 3's own accessors are stricter: `asString()`
 * of a JSON null is "" (it was "null") and of an object or an array an exception (it was ""); `asInt()`,
 * `asBoolean()`, `decimalValue()` and the others throw where Jackson 2 answered 0, false or a default. Stored
 * documents, the engine's output and request trees were all written against the lenient reading, so every read
 * of a node's value in this code base goes through here and keeps its meaning. `LenientTest` holds the table.
 *
 * New code may call Jackson's accessors directly where a strict reading is what it wants.
 */
public final class Lenient {
    private static final JsonMapper MAPPER = builder().build();

    private Lenient() {
    }

    /**
     * A mapper with Jackson 2's defaults (what `new ObjectMapper()` was), for code and tests that have no use for
     * the application's own, which application.yml configures the same way.
     */
    public static JsonMapper mapper() {
        return MAPPER;
    }

    /** {@link #mapper()} before it is built, for a test that sets it up as the application's is. */
    public static JsonMapper.Builder builder() {
        return JsonMapper.builder(JsonFactory.builder()
                        .streamReadConstraints(StreamReadConstraints.builder().maxNestingDepth(1000).maxStringLength(20_000_000).build())
                        .streamWriteConstraints(StreamWriteConstraints.builder().maxNestingDepth(1000).build())
                        .build())
                .configureForJackson2()
                .constructorDetector(CONSTRUCTORS)
                .disable(JsonWriteFeature.COMBINE_UNICODE_SURROGATES_IN_UTF8);
    }

    /**
     * A class with a constructor without arguments is made with it and written in the order of its fields, as under
     * Jackson 2. Jackson 3 would take a constructor whose parameters it can name instead (every generated model has
     * one, for its required fields): a field left out would then arrive as null where it was "not given", and the
     * fields named in that constructor would be written first. The application's mapper is given the same
     * (`JsonConfiguration`).
     */
    public static final ConstructorDetector CONSTRUCTORS = ConstructorDetector.DEFAULT.withAllowImplicitWithDefaultConstructor(false);

    /** `writeValue(out, value)`: a failed write is the IOException it was (Jackson 3 wraps it in an unchecked one). */
    public static void write(ObjectMapper mapper, OutputStream out, Object value) throws IOException {
        try {
            mapper.writeValue(out, value);
        } catch (JacksonIOException failure) {
            throw failure.getCause();
        }
    }

    /** `asText()`: a string's value, a number or a boolean as written, "null" for null, "" for a container or nothing. */
    public static String text(JsonNode node) {
        if (node.isString()) return node.stringValue();
        if (node.isNull()) return "null";
        if (node.isMissingNode() || node.isContainer()) return "";
        if (node.isPojo()) {
            Object pojo = ((POJONode) node).getPojo();
            // Bytes were a binary node, whose text is their Base64.
            return pojo instanceof byte[] bytes ? Base64.getEncoder().encodeToString(bytes) : String.valueOf(pojo);
        }
        return node.asString();
    }

    /** `asText(fallback)`: the fallback for null and for nothing; otherwise as {@link #text(JsonNode)}. */
    public static String text(JsonNode node, String fallback) {
        if (node.isNull() || node.isMissingNode()) return fallback;
        if (node.isPojo() && ((POJONode) node).getPojo() == null) return fallback;
        return text(node);
    }

    /** `textValue()`: a string's value; null for everything else. */
    public static String textValue(JsonNode node) {
        return node.isString() ? node.stringValue() : null;
    }

    /** `asInt()`. */
    public static int asInt(JsonNode node) {
        return asInt(node, 0);
    }

    /** `asInt(fallback)`: a number cut to an int, a string that reads as a number, a boolean as 1 or 0. */
    public static int asInt(JsonNode node, int fallback) {
        if (node.isNumber()) return node.numberValue().intValue();
        if (node.isBoolean()) return node.booleanValue() ? 1 : 0;
        if (node.isString()) return parseInt(node.stringValue(), fallback);
        if (node.isPojo() && ((POJONode) node).getPojo() instanceof Number number) return number.intValue();
        return fallback;
    }

    /** `asLong()`. */
    public static long asLong(JsonNode node) {
        return asLong(node, 0L);
    }

    /** `asLong(fallback)`. */
    public static long asLong(JsonNode node, long fallback) {
        if (node.isNumber()) return node.numberValue().longValue();
        if (node.isBoolean()) return node.booleanValue() ? 1L : 0L;
        if (node.isString()) return parseLong(node.stringValue(), fallback);
        if (node.isPojo() && ((POJONode) node).getPojo() instanceof Number number) return number.longValue();
        return fallback;
    }

    /** `asDouble()`. */
    public static double asDouble(JsonNode node) {
        return asDouble(node, 0.0);
    }

    /** `asDouble(fallback)`. */
    public static double asDouble(JsonNode node, double fallback) {
        if (node.isNumber()) return node.numberValue().doubleValue();
        if (node.isBoolean()) return node.booleanValue() ? 1.0 : 0.0;
        if (node.isString()) return parseDouble(node.stringValue(), fallback);
        if (node.isPojo() && ((POJONode) node).getPojo() instanceof Number number) return number.doubleValue();
        return fallback;
    }

    /** `asBoolean()`. */
    public static boolean asBoolean(JsonNode node) {
        return asBoolean(node, false);
    }

    /** `asBoolean(fallback)`: a boolean, a whole number that is not 0, the strings "true" and "false". */
    public static boolean asBoolean(JsonNode node, boolean fallback) {
        if (node.isBoolean()) return node.booleanValue();
        if (node.isInt() || node.isLong() || node.isShort()) return node.numberValue().longValue() != 0;
        if (node.isBigInteger()) return !BigInteger.ZERO.equals(node.numberValue());
        if (node.isString()) {
            String value = node.stringValue().trim();
            if ("true".equals(value)) return true;
            if ("false".equals(value)) return false;
            return fallback;
        }
        if (node.isPojo() && ((POJONode) node).getPojo() instanceof Boolean flag) return flag;
        return fallback;
    }

    /** `intValue()`: a number cut to an int; 0 for everything else. */
    public static int intValue(JsonNode node) {
        return node.isNumber() ? node.numberValue().intValue() : 0;
    }

    /** `longValue()`. */
    public static long longValue(JsonNode node) {
        return node.isNumber() ? node.numberValue().longValue() : 0L;
    }

    /** `doubleValue()`. */
    public static double doubleValue(JsonNode node) {
        return node.isNumber() ? node.numberValue().doubleValue() : 0.0;
    }

    /** `decimalValue()`: a number's decimal value; 0 for everything else. */
    public static BigDecimal decimalValue(JsonNode node) {
        return node.isNumber() ? node.decimalValue() : BigDecimal.ZERO;
    }

    /** `booleanValue()`: a boolean's value; false for everything else. */
    public static boolean booleanValue(JsonNode node) {
        return node.isBoolean() && node.booleanValue();
    }

    /** `numberValue()`: a number's value; null for everything else. */
    public static Number numberValue(JsonNode node) {
        return node.isNumber() ? node.numberValue() : null;
    }

    /** `canConvertToLong()`: a number within a long's range, whole or not (Jackson 3 refuses one with a fraction). */
    public static boolean canConvertToLong(JsonNode node) {
        if (!node.isNumber()) return false;
        Number value = node.numberValue();
        if (value instanceof BigInteger big) return big.bitLength() <= 63;
        if (value instanceof BigDecimal decimal) {
            return decimal.compareTo(BigDecimal.valueOf(Long.MIN_VALUE)) >= 0 && decimal.compareTo(BigDecimal.valueOf(Long.MAX_VALUE)) <= 0;
        }
        if (value instanceof Double || value instanceof Float) {
            double real = value.doubleValue();
            return real >= Long.MIN_VALUE && real <= Long.MAX_VALUE;
        }
        return true;
    }

    // Jackson 2's NumberInput.parseAsInt, parseAsLong and parseAsDouble.

    private static int parseInt(String text, int fallback) {
        String value = text.trim();
        int length = value.length();
        if (length == 0) return fallback;
        int at = 0;
        char sign = value.charAt(0);
        if (sign == '+') {
            value = value.substring(1);
            length = value.length();
        } else if (sign == '-') {
            at = 1;
        }
        for (; at < length; at++) {
            char c = value.charAt(at);
            if (c > '9' || c < '0') {
                try {
                    return (int) Double.parseDouble(value);
                } catch (NumberFormatException notANumber) {
                    return fallback;
                }
            }
        }
        try {
            return Integer.parseInt(value);
        } catch (NumberFormatException outOfRange) {
            return fallback;
        }
    }

    private static long parseLong(String text, long fallback) {
        String value = text.trim();
        int length = value.length();
        if (length == 0) return fallback;
        int at = 0;
        char sign = value.charAt(0);
        if (sign == '+') {
            value = value.substring(1);
            length = value.length();
        } else if (sign == '-') {
            at = 1;
        }
        for (; at < length; at++) {
            char c = value.charAt(at);
            if (c > '9' || c < '0') {
                try {
                    return (long) Double.parseDouble(value);
                } catch (NumberFormatException notANumber) {
                    return fallback;
                }
            }
        }
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException outOfRange) {
            return fallback;
        }
    }

    private static double parseDouble(String text, double fallback) {
        String value = text.trim();
        if (value.isEmpty()) return fallback;
        try {
            return Double.parseDouble(value);
        } catch (NumberFormatException notANumber) {
            return fallback;
        }
    }

    /**
     * The input or output failure under a failure, or null. Jackson 3 reports a failed read or write of the stream as
     * an unchecked {@link JacksonIOException}, and Spring wraps that again where Jackson 2 let the IOException through;
     * the code that tells a reader that has gone from a real failure looks here.
     */
    public static IOException ioFailure(Throwable failure) {
        Throwable at = failure;
        for (int depth = 0; at != null && depth < 8; depth++) {
            if (at instanceof IOException io) return io;
            if (at instanceof JacksonIOException wrapped && wrapped.getCause() != null) return wrapped.getCause();
            at = at.getCause();
        }
        return null;
    }
}
