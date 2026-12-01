package com.boqlet.api.http;

import com.boqlet.api.identity.IdentityFilter;
import com.boqlet.api.identity.IdentityService;
import com.boqlet.api.identity.Sessions;
import com.boqlet.api.identity.NativeCredentials;
import com.boqlet.api.identity.NativeIdentityFilter;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.DispatcherType;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.AnonymousAuthenticationFilter;

@Configuration
class SecurityConfiguration {
    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity security, ObjectMapper json,
            ObjectProvider<JwtDecoder> decoders, IdentityService identities, Sessions sessions,
            ObjectProvider<NativeCredentials> nativeCredentials, @Value("${BOQLET_APP_URL:}") String origin) throws Exception {
        AuthenticationEntryPoint unauthenticated = (request, response, failure) -> {
            response.setStatus(401);
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            json.writeValue(response.getOutputStream(), new ApiError("unauthenticated", "Sign in to continue."));
        };
        security
                .sessionManagement(policy -> policy.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .requestCache(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                // Native cookie requests have an exact Origin check in NativeIdentityFilter.
                .csrf(AbstractHttpConfigurer::disable)
                // TF-046: nosniff, frame DENY and no-cache are Spring's defaults. HSTS is sent on every answer
                // when the app is served over https: TLS ends at the proxy, so the request Java sees is plain
                // HTTP and Spring's default (secure requests only) never sent it.
                .headers(headers -> {
                    headers.contentTypeOptions(org.springframework.security.config.Customizer.withDefaults());
                    if (origin.startsWith("https://")) {
                        headers.httpStrictTransportSecurity(hsts -> hsts.requestMatcher(
                                org.springframework.security.web.util.matcher.AnyRequestMatcher.INSTANCE)
                                .includeSubDomains(true).maxAgeInSeconds(31_536_000));
                    }
                })
                .authorizeHttpRequests(requests -> requests
                        // The error page answers what failed on the request dispatch (TF-071): it must not ask to sign in.
                        .dispatcherTypeMatchers(DispatcherType.ASYNC, DispatcherType.ERROR).permitAll()
                        .requestMatchers(HttpMethod.GET, "/actuator/health", "/actuator/health/**").permitAll()
                        .requestMatchers(HttpMethod.HEAD, "/actuator/health", "/actuator/health/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/actuator/prometheus").permitAll()
                        // HEAD is a GET without the body: the same public routes (TF-083, RequestPaths.publicRead).
                        .requestMatchers(HttpMethod.GET, "/api/v1/plans", "/api/v1/auth/sign-up", "/api/v1/invitations/*", "/api/v1/legal/*", "/api/v1/support", "/api/v1/public/**").permitAll()
                        .requestMatchers(HttpMethod.HEAD, "/api/v1/plans", "/api/v1/auth/sign-up", "/api/v1/invitations/*", "/api/v1/legal/*", "/api/v1/support", "/api/v1/public/**").permitAll()
                        .requestMatchers(HttpMethod.POST, "/api/v1/webhooks/billing/*").permitAll()
                        .requestMatchers(HttpMethod.POST, RequestPaths.AUTH_ACTIONS.toArray(String[]::new)).permitAll()
                        // SCIM (review D-51) answers with its own token check (ScimController), never a session's.
                        .requestMatchers("/api/v1/scim/**").permitAll()
                        .requestMatchers("/api/v1/**").authenticated()
                        .anyRequest().denyAll())
                .exceptionHandling(errors -> errors.authenticationEntryPoint(unauthenticated));
        var nativeAuth = nativeCredentials.getIfAvailable();
        if (nativeAuth != null) {
            security.addFilterBefore(new NativeIdentityFilter(nativeAuth, identities, json, origin), AnonymousAuthenticationFilter.class);
            return security.build();
        }
        var decoder = decoders.getIfAvailable();
        if (decoder != null) {
            var bearer = new DefaultBearerTokenResolver();
            security.oauth2ResourceServer(oauth -> oauth.authenticationEntryPoint(unauthenticated)
                    .bearerTokenResolver(request -> {
                        String path = com.boqlet.api.http.RequestPaths.of(request);
                        boolean publicRoute = com.boqlet.api.http.RequestPaths.publicRead(request)
                                || (request.getMethod().equals("POST") && path.startsWith("/api/v1/webhooks/billing/"))
                                || com.boqlet.api.http.RequestPaths.scim(path);
                        return publicRoute ? null : bearer.resolve(request);
                    })
                    .jwt(tokens -> tokens.decoder(decoder)));
            security.addFilterAfter(new IdentityFilter(identities, sessions, json), BearerTokenAuthenticationFilter.class);
        }
        return security.build();
    }
}
