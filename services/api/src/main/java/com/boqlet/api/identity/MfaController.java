package com.boqlet.api.identity;

import com.boqlet.contract.api.MfaApi;
import com.boqlet.contract.model.MfaCode;
import com.boqlet.contract.model.MfaRecoveryCodes;
import com.boqlet.contract.model.MfaSetup;
import com.boqlet.contract.model.MfaStatus;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

/** Review D-47: the person's own second factor (an authenticator app, TOTP, with recovery codes). */
@RestController
class MfaController implements MfaApi {
    private final Mfa mfa;
    private final IdentityService identities;

    MfaController(Mfa mfa, IdentityService identities) {
        this.mfa = mfa;
        this.identities = identities;
    }

    @Override
    public ResponseEntity<MfaStatus> getMfa() {
        var status = mfa.status(actor());
        return ResponseEntity.ok(new MfaStatus(status.enabled(), status.recoveryCodesLeft()));
    }

    @Override
    public ResponseEntity<MfaSetup> startMfa() {
        UUID actor = actor();
        var started = mfa.start(actor, identities.user(actor).getEmail());
        return ResponseEntity.ok(new MfaSetup(started.secret(), started.uri()));
    }

    @Override
    public ResponseEntity<MfaRecoveryCodes> confirmMfa(MfaCode request) {
        return ResponseEntity.ok(new MfaRecoveryCodes(mfa.confirm(actor(), request.getCode())));
    }

    @Override
    public ResponseEntity<MfaRecoveryCodes> regenerateMfaRecoveryCodes(MfaCode request) {
        return ResponseEntity.ok(new MfaRecoveryCodes(mfa.regenerate(actor(), request.getCode())));
    }

    @Override
    public ResponseEntity<Void> disableMfa(MfaCode request) {
        mfa.disable(actor(), request.getCode());
        return ResponseEntity.noContent().build();
    }

    private static UUID actor() {
        return Login.current().userId();
    }
}
