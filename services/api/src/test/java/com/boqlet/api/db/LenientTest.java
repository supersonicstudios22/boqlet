package com.boqlet.api.db;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.math.BigDecimal;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

/**
 * D325: {@link Lenient} reads a node's value as Jackson 2's accessors did. `lenient-jackson2.txt` is what Jackson
 * 2.21's `asText()`, `asInt()`, `decimalValue()` and the others answered for these nodes (written by the same
 * program on Jackson 2 during the Spring Boot 4 migration); every line must still hold on Jackson 3.
 */
class LenientTest {
    @Test
    void aNodeIsReadAsJackson2ReadIt() throws Exception {
        ObjectMapper m = Lenient.mapper();
        JsonNodeFactory f = JsonNodeFactory.instance;
        List<JsonNode> nodes = new ArrayList<>();
        List<String> names = new ArrayList<>();
        String src = "[\"abc\",\"\",\" 12 \",\"12\",\"-7\",\"12.7\",\"1e3\",\"99999999999\",\"true\",\"false\",\"TRUE\",\" true \",\"null\",\"0\",\"1\",\"+5\",\"0x10\",\"NaN\",\"Infinity\",\"1d\",\"-\",\"+\",\"1_0\",\"-12.9\",\"9223372036854775808\",\"1e30\",\" false \",\"True\",0,1,-5,12,2147483648,-2147483649,9223372036854775808,1.0,1.5,-1.5,1.999,1e3,1E40,0.1,100.00,0.0,-0.0,1e-7,123456789.123456789,12345678901234567890.123,1E400,true,false,null,{},{\"a\":1},[],[1]]";
        JsonNode arr = m.readTree(src);
        int i = 0; for (JsonNode n : arr) { nodes.add(n); names.add("json#" + (i++) + " " + n.getNodeType()); }
        nodes.add(arr.path(999)); names.add("missing");
        String[] decs = {"1.50","100","1E+3","0.00","0","-2.500","1234567890123456789012345678.9000","1E-10","0E-8","12.0"};
        for (String d : decs) { nodes.add(f.numberNode(new BigDecimal(d))); names.add("dec(" + d + ")"); ObjectNode o = f.objectNode(); o.put("v", new BigDecimal(d)); nodes.add(o.get("v")); names.add("put-dec(" + d + ")"); }
        nodes.add(f.numberNode(1.5f)); names.add("float 1.5"); nodes.add(f.numberNode((short) 3)); names.add("short 3");
        nodes.add(f.numberNode(new BigInteger("123456789012345678901234567890"))); names.add("bigint");
        nodes.add(f.numberNode(Double.NaN)); names.add("NaN"); nodes.add(f.numberNode(1e300)); names.add("1e300"); nodes.add(f.numberNode(3_000_000_000.7)); names.add("3e9.7");
        nodes.add(f.numberNode(5L)); names.add("long 5"); nodes.add(f.numberNode(Long.MAX_VALUE)); names.add("long max");
        nodes.add(f.binaryNode(new byte[] {1, 2, 3})); names.add("binary"); nodes.add(f.pojoNode(java.time.LocalDate.of(2026, 1, 2))); names.add("pojo");
        nodes.add(f.pojoNode(null)); names.add("pojo null"); nodes.add(f.numberNode(new BigDecimal("9223372036854775807.5"))); names.add("dec long max .5"); nodes.add(f.numberNode(new BigDecimal("9223372036854775808"))); names.add("dec over long"); nodes.add(f.numberNode(new BigInteger("9223372036854775807"))); names.add("bigint long max"); nodes.add(f.numberNode(new BigInteger("-9223372036854775809"))); names.add("bigint under long"); nodes.add(f.numberNode(9.3e18)); names.add("9.3e18"); nodes.add(f.numberNode(-9.223372036854775808e18)); names.add("-2^63"); nodes.add(f.numberNode(Double.POSITIVE_INFINITY)); names.add("inf");
        Map<String, Function<JsonNode, Object>> fs = new LinkedHashMap<>();
        fs.put("text", Lenient::text);
        fs.put("text(D)", n -> Lenient.text(n, "D"));
        fs.put("textValue", Lenient::textValue);
        fs.put("int", Lenient::asInt);
        fs.put("int(7)", n -> Lenient.asInt(n, 7));
        fs.put("long", Lenient::asLong);
        fs.put("long(7)", n -> Lenient.asLong(n, 7L));
        fs.put("double", Lenient::asDouble);
        fs.put("double(7.5)", n -> Lenient.asDouble(n, 7.5));
        fs.put("bool", Lenient::asBoolean);
        fs.put("bool(true)", n -> Lenient.asBoolean(n, true));
        fs.put("intValue", Lenient::intValue);
        fs.put("longValue", Lenient::longValue);
        fs.put("doubleValue", Lenient::doubleValue);
        fs.put("decimalValue", Lenient::decimalValue);
        fs.put("booleanValue", Lenient::booleanValue);
        fs.put("numberValue", Lenient::numberValue);
        fs.put("canLong", Lenient::canConvertToLong);
        var now = new ArrayList<String>();
        for (int k = 0; k < nodes.size(); k++) {
            for (var e : fs.entrySet()) now.add(names.get(k) + " | " + e.getKey() + " | " + run(e.getValue(), nodes.get(k)));
        }
        var jackson2 = new ArrayList<String>();
        try (var lines = new BufferedReader(new InputStreamReader(
                LenientTest.class.getResourceAsStream("/lenient-jackson2.txt"), StandardCharsets.UTF_8))) {
            for (String line; (line = lines.readLine()) != null;) jackson2.add(line);
        }
        assertThat(jackson2).hasSizeGreaterThan(1500);
        assertThat(now).containsExactlyElementsOf(jackson2);
    }

    /** Jackson 2 kept bytes as a binary node, whose text is their Base64; Jackson 3's `valueToTree` keeps the array. */
    @Test
    void bytesReadAsTheirBase64() {
        JsonNode tree = Lenient.mapper().valueToTree(Map.of("bytes", new byte[] {1, 2, 3}));
        assertThat(Lenient.text(tree.path("bytes"))).isEqualTo("AQID");
        assertThat(tree.toString()).isEqualTo("{\"bytes\":\"AQID\"}");
    }

    /**
     * A generated model has a constructor without arguments and one for its required fields. Jackson 2 made the object
     * with the first and wrote the fields in their order; Jackson 3 alone would take the second (a field left out is
     * then null, not "not given") and write its parameters first, which moved `positionNo` away from `sortIndex` in
     * every line of a run (RunLineViews puts the two in a stored line's text side by side).
     */
    @Test
    void aClassWithANoArgumentConstructorIsMadeWithItAndWrittenInTheOrderOfItsFields() {
        ObjectMapper m = Lenient.builder().enable(MapperFeature.DETECT_PARAMETER_NAMES).build();
        Model read = m.readValue("{\"key\":\"a\",\"positionNo\":\"z\"}", Model.class);
        assertThat(read.madeWithItsRequiredFields).isFalse();
        assertThat(read.getPositionNo()).isEqualTo("z");
        Model written = new Model("k", 1);
        written.setFamily("f");
        written.setPositionNo("p");
        assertThat(m.writeValueAsString(written)).isEqualTo("{\"key\":\"k\",\"family\":\"f\",\"sortIndex\":1,\"positionNo\":\"p\"}");
    }

    /** The shape of a generated model: fields, a constructor without arguments, one with the required fields. */
    public static class Model {
        private String key;
        private String family;
        private Integer sortIndex;
        private String positionNo;
        @JsonIgnore
        boolean madeWithItsRequiredFields;

        public Model() {}

        public Model(String key, Integer sortIndex) {
            this.key = key;
            this.sortIndex = sortIndex;
            this.madeWithItsRequiredFields = true;
        }

        @JsonProperty("key")
        public String getKey() {
            return key;
        }

        @JsonProperty("key")
        public void setKey(String key) {
            this.key = key;
        }

        @JsonProperty("family")
        public String getFamily() {
            return family;
        }

        @JsonProperty("family")
        public void setFamily(String family) {
            this.family = family;
        }

        @JsonProperty("sortIndex")
        public Integer getSortIndex() {
            return sortIndex;
        }

        @JsonProperty("sortIndex")
        public void setSortIndex(Integer sortIndex) {
            this.sortIndex = sortIndex;
        }

        @JsonProperty("positionNo")
        public String getPositionNo() {
            return positionNo;
        }

        @JsonProperty("positionNo")
        public void setPositionNo(String positionNo) {
            this.positionNo = positionNo;
        }
    }

    private static String run(Function<JsonNode, Object> read, JsonNode node) {
        try {
            Object value = read.apply(node);
            return value == null ? "<null>" : value instanceof String text ? '"' + text + '"' : value.getClass().getSimpleName() + ":" + value;
        } catch (RuntimeException failure) {
            return "THROWS";
        }
    }
}
