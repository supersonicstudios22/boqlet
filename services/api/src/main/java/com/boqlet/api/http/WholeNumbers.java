package com.boqlet.api.http;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.deser.std.NumberDeserializers;
import com.fasterxml.jackson.databind.deser.std.StdScalarDeserializer;
import com.fasterxml.jackson.databind.module.SimpleModule;
import java.io.IOException;
import java.math.BigDecimal;
import java.util.List;
import java.util.function.Function;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * QA BUG-087: an integer field of a request body takes a whole number. Jackson's default cuts a fraction off
 * ({@code 720.9} was stored as 720); here it is refused ({@code 400 invalid_body}), while {@code 720.0}, an integer
 * for the contract's JSON Schema, is still read.
 *
 * <p>Only request bodies: the converter reads them with a copy of the API's {@link ObjectMapper}. The shared one also
 * reads stored documents and the engine's output, where a number that was accepted before must not become a failure.
 */
@Configuration
class WholeNumbers implements WebMvcConfigurer {
    private final ObjectMapper bodies;

    WholeNumbers(ObjectMapper json) {
        var module = new SimpleModule("whole-numbers");
        whole(module, Integer.class, Integer.TYPE, BigDecimal::intValueExact);
        whole(module, Long.class, Long.TYPE, BigDecimal::longValueExact);
        this.bodies = json.copy().registerModule(module);
    }

    @Override
    public void extendMessageConverters(List<HttpMessageConverter<?>> converters) {
        for (var converter : converters) {
            if (converter instanceof MappingJackson2HttpMessageConverter jackson) jackson.setObjectMapper(bodies);
        }
    }

    @SuppressWarnings("unchecked")
    private static <T> void whole(SimpleModule module, Class<T> boxed, Class<T> primitive, Function<BigDecimal, T> exact) {
        module.addDeserializer(boxed, new Whole<>(boxed, (JsonDeserializer<T>) NumberDeserializers.find(boxed, boxed.getName()), exact));
        module.addDeserializer(primitive, new Whole<>(primitive, (JsonDeserializer<T>) NumberDeserializers.find(primitive, primitive.getName()), exact));
    }

    /** Jackson's own reading of the type, except for a number written with a fraction or an exponent. */
    private static final class Whole<T> extends StdScalarDeserializer<T> {
        private final transient JsonDeserializer<T> standard;
        private final transient Function<BigDecimal, T> exact;

        Whole(Class<T> type, JsonDeserializer<T> standard, Function<BigDecimal, T> exact) {
            super(type);
            this.standard = standard;
            this.exact = exact;
        }

        @Override
        public T deserialize(JsonParser parser, DeserializationContext context) throws IOException {
            if (!parser.hasToken(JsonToken.VALUE_NUMBER_FLOAT)) return standard.deserialize(parser, context);
            try {
                return exact.apply(parser.getDecimalValue());       // throws for a fraction and for a value out of range
            } catch (ArithmeticException notWhole) {
                return (T) context.handleWeirdNumberValue(handledType(), parser.getNumberValue(), "not a whole number in range");
            }
        }

        @Override
        public T getNullValue(DeserializationContext context) throws com.fasterxml.jackson.databind.JsonMappingException {
            return standard.getNullValue(context);
        }
    }
}
