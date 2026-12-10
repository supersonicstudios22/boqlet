package com.boqlet.api.identity.sso;

/**
 * Proof that an org controls an email domain (review D-51): a TXT record at `_boqlet-verification.<domain>` holding
 * `boqlet-domain-verification=<token>`. {@link DnsDomainVerifier} asks DNS; tests replace the bean.
 */
public interface DomainVerifier {
    /** Whether one of the TXT records at the name is exactly the value. */
    boolean hasTxtRecord(String name, String value);
}
