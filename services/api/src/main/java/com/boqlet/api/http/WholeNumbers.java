package com.boqlet.api.http;

import java.math.BigDecimal;
import java.util.function.Function;
import org.springframework.boot.http.converter.autoconfigure.ServerHttpMessageConvertersCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.deser.jdk.NumberDeserializers;
import tools.jackson.databind.deser.std.StdScalarDeserializer;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.module.SimpleModule;

/**
 * QA BUG-087: an integer field of a request body takes a whole number. Jackson's default cuts a fraction off
 * ({@code 720.9} was stored as 720); here it is refused ({@code 400 invalid_body}), while {@code 720.0}, an integer
 * for the contract's JSON Schema, is still read.
 *
 * <p>Only request bodies: the converter reads them with a copy of the API's {@link ObjectMapper}. The shared one also
 * reads stored documents and the engine's output, where a number that was accepted before must not become a failure.
 */
@Configuration
class WholeNumbers {
    /** After Spring Boot's own customizer, which gives the converter the shared mapper. */
    @Bean
    @Order(Ordered.LOWEST_PRECEDENCE)
    ServerHttpMessageConvertersCustomizer wholeNumberBodies(JsonMapper json) {
        var module = new SimpleModule("whole-numbers");
        whole(module, Integer.class, Integer.TYPE, BigDecimal::intValueExact);
        whole(module, Long.class, Long.TYPE, BigDecimal::longValueExact);
        JsonMapper bodies = json.rebuild().addModule(module).build();
        return converters -> converters.withJsonConverter(new JacksonJsonHttpMessageConverter(bodies));
    }

    @SuppressWarnings("unchecked")
    private static <T> void whole(SimpleModule module, Class<T> boxed, Class<T> primitive, Function<BigDecimal, T> exact) {
        module.addDeserializer(boxed, new Whole<>(boxed, (ValueDeserializer<T>) NumberDeserializers.find(boxed), exact));
        module.addDeserializer(primitive, new Whole<>(primitive, (ValueDeserializer<T>) NumberDeserializers.find(primitive), exact));
    }

    /** Jackson's own reading of the type, except for a number written with a fraction or an exponent. */
    private static final class Whole<T> extends StdScalarDeserializer<T> {
        private final transient ValueDeserializer<T> standard;
        private final transient Function<BigDecimal, T> exact;

        Whole(Class<T> type, ValueDeserializer<T> standard, Function<BigDecimal, T> exact) {
            super(type);
            this.standard = standard;
            this.exact = exact;
        }

        @Override
        @SuppressWarnings("unchecked")
        public T deserialize(JsonParser parser, DeserializationContext context) {
            if (!parser.hasToken(JsonToken.VALUE_NUMBER_FLOAT)) return standard.deserialize(parser, context);
            try {
                return exact.apply(parser.getDecimalValue());       // throws for a fraction and for a value out of range
            } catch (ArithmeticException notWhole) {
                return (T) context.handleWeirdNumberValue(handledType(), parser.getNumberValue(), "not a whole number in range");
            }
        }

        @Override
        public Object getNullValue(DeserializationContext context) {
            return standard.getNullValue(context);
        }
    }
}
