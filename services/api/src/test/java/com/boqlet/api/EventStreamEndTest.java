package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;

import jakarta.servlet.http.Cookie;
import java.io.InputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-091: an event stream whose reader has gone ends quietly. Over a real server (the container's error handling
 * of a broken connection doesn't happen in MockMvc): streams are opened on a raw socket and reset while events for
 * their person are being written; the log has no ERROR line and no thread dies with an exception.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + EventStreamEndTest.ORIGIN, "boqlet.auth.secure-cookie=false",
                "boqlet.auth.invitation-secret=event-stream-end-test-signing-secret-2026"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
@ExtendWith(OutputCaptureExtension.class)
class EventStreamEndTest {
    static final String ORIGIN = "https://booqlet.test";

    @Container static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @LocalServerPort int port;
    @Autowired JdbcTemplate db;
    @Autowired MockMvc http;

    @Test
    void aStreamWhoseReaderHasGoneEndsWithoutAnErrorLine(CapturedOutput output) throws Exception {
        db.update("DELETE FROM native_auth_limits");
        String email = "stream-" + UUID.randomUUID().toString().substring(0, 8) + "@example.test";
        Cookie session = new NativeSignIn(http, db, ORIGIN).browser(email, "Stream Reader");
        UUID user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, email);
        for (int round = 0; round < 24; round++) {
            var socket = new Socket("localhost", port);
            socket.getOutputStream().write(("GET /api/v1/events HTTP/1.1\r\nHost: localhost:" + port + "\r\nAccept: text/event-stream\r\n"
                    + "Cookie: " + session.getName() + "=" + session.getValue() + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            socket.getOutputStream().flush();
            assertThat(readUntil(socket.getInputStream(), "connected")).as("the stream opens (round %d)", round).contains(" 200");
            int events = 1 + round % 4;
            Thread writer = Thread.ofPlatform().start(() -> {
                for (int i = 0; i < events * 5; i++) publish(user);
            });
            if (round % 3 == 0) Thread.sleep(2 * (round % 5));
            if (round % 2 == 0) socket.setSoLinger(true, 0);         // a reset; otherwise an ordinary close
            socket.close();
            writer.join();
            publish(user);
            Thread.sleep(150);
        }
        Thread.sleep(1500);
        assertThat(output.getAll()).doesNotContain(" ERROR ").doesNotContain("Exception in thread");
    }

    private void publish(UUID user) {
        db.query("SELECT boq_event(NULL, NULL, ?, NULL, 'notification.created', '{}'::jsonb)", row -> {}, user);
    }

    private static String readUntil(InputStream in, String marker) throws Exception {
        var read = new StringBuilder();
        byte[] buffer = new byte[2048];
        long deadline = System.currentTimeMillis() + 10_000;
        while (read.indexOf(marker) < 0 && System.currentTimeMillis() < deadline) {
            int n = in.read(buffer);
            if (n < 0) break;
            read.append(new String(buffer, 0, n, StandardCharsets.UTF_8));
        }
        return read.toString();
    }
}
