package com.boqlet.api.http;

import com.boqlet.api.db.Lenient;
import org.openapitools.jackson.nullable.JsonNullableJackson3Module;
import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
class JsonConfiguration {
    @Bean
    JsonNullableJackson3Module jsonNullableModule() {
        return new JsonNullableJackson3Module();
    }

    /** What `spring.jackson.*` has no setting for (D325): which constructor makes an object, {@link Lenient#CONSTRUCTORS}. */
    @Bean
    JsonMapperBuilderCustomizer constructorsAsJackson2() {
        return builder -> builder.constructorDetector(Lenient.CONSTRUCTORS);
    }
}
