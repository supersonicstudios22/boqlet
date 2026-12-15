package com.boqlet.api.readiness;

import com.boqlet.contract.api.ReadinessApi;
import com.boqlet.contract.model.ReadinessCheck;
import com.boqlet.contract.model.ReadinessCheckStarted;
import com.boqlet.contract.model.StartReadinessCheckRequest;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

/**
 * The public readiness check's routes (no session; the Origin check applies to the POSTs). The token is in the URL,
 * so every answer is `no-store` and sends no referrer.
 */
@RestController
class ReadinessController implements ReadinessApi {
    private final ReadinessChecks checks;
    private final HttpServletRequest request;

    ReadinessController(ReadinessChecks checks, HttpServletRequest request) {
        this.checks = checks;
        this.request = request;
    }

    @Override
    public ResponseEntity<ReadinessCheckStarted> startReadinessCheck(StartReadinessCheckRequest body) {
        return answer(HttpStatus.CREATED, checks.start(body, request.getRemoteAddr()));
    }

    @Override
    public ResponseEntity<ReadinessCheck> completeReadinessCheck(String token) {
        return answer(HttpStatus.ACCEPTED, checks.complete(token, request.getRemoteAddr()));
    }

    @Override
    public ResponseEntity<ReadinessCheck> getReadinessCheck(String token) {
        return answer(HttpStatus.OK, checks.get(token, request.getRemoteAddr()));
    }

    private static <T> ResponseEntity<T> answer(HttpStatus status, T body) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).header("Referrer-Policy", "no-referrer").body(body);
    }
}
