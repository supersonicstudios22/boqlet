package com.boqlet.api.http;

/**
 * Review D-49: told of every refused call ({@code 403}, {@code 404}) after its answer is decided, so the refusal can
 * be audited without the HTTP layer knowing the audit trail. The route is the matched pattern ({@code
 * /api/v1/boqs/{boqId}}), never the path with its ids.
 */
public interface DeniedAccess {
    void denied(String method, String route, int status, String code);
}
