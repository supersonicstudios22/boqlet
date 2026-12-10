package com.boqlet.api.db;

import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

@Component
public class StoredJson {
    private final ObjectMapper mapper;

    public StoredJson(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    public <T> T read(String encoded, Class<T> type) {
        try {
            return encoded == null ? null : mapper.readValue(encoded, type);
        } catch (JacksonException failure) {
            throw new IllegalStateException("Invalid stored " + type.getSimpleName(), failure);
        }
    }

    /** A tree as a typed value, without writing it out and parsing it again. */
    public <T> T convert(tools.jackson.databind.JsonNode tree, Class<T> type) {
        try {
            return mapper.treeToValue(tree, type);
        } catch (JacksonException failure) {
            throw new IllegalStateException("Invalid stored " + type.getSimpleName(), failure);
        }
    }

    public ObjectNode object(Object data) {
        return data == null ? mapper.createObjectNode() : mapper.valueToTree(data);
    }

    /** Any value as JSON; null is JSON null (unlike {@link #object}, which drops null fields). */
    public tools.jackson.databind.JsonNode tree(Object value) {
        return value == null ? tools.jackson.databind.node.NullNode.getInstance() : mapper.valueToTree(value);
    }
}
