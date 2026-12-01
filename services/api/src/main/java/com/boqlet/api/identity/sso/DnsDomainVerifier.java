package com.boqlet.api.identity.sso;

import java.util.Hashtable;
import javax.naming.NamingException;
import javax.naming.directory.Attribute;
import javax.naming.directory.InitialDirContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Looks the TXT record up with the JDK's DNS provider (JNDI), through the resolvers the host is configured with: 3 s
 * for the first try, two retries. A name that doesn't exist or has no TXT record is "not found"; so is a lookup that
 * fails (logged without the token).
 */
@Component
class DnsDomainVerifier implements DomainVerifier {
    private static final Logger LOG = LoggerFactory.getLogger(DnsDomainVerifier.class);

    // BanJNDI guards against JNDI lookups that bind or deserialize objects (LDAP, RMI). Only the DNS provider is named
    // here (`DnsContextFactory`), and `getAttributes` on it reads resource records as strings; nothing is deserialized.
    // JdkObsolete: JNDI's InitialDirContext takes its environment as a Hashtable; there is no other type to pass.
    @SuppressWarnings({"BanJNDI", "JdkObsolete"})
    @Override
    public boolean hasTxtRecord(String name, String value) {
        var environment = new Hashtable<String, String>();
        environment.put("java.naming.factory.initial", "com.sun.jndi.dns.DnsContextFactory");
        environment.put("com.sun.jndi.dns.timeout.initial", "3000");
        environment.put("com.sun.jndi.dns.timeout.retries", "2");
        InitialDirContext context = null;
        try {
            context = new InitialDirContext(environment);
            Attribute records = context.getAttributes(name, new String[] {"TXT"}).get("TXT");
            if (records == null) return false;
            for (int i = 0; i < records.size(); i++) {
                if (value.equals(unquote(String.valueOf(records.get(i))))) return true;
            }
            return false;
        } catch (javax.naming.NameNotFoundException missing) {
            return false;
        } catch (NamingException failed) {
            LOG.warn("TXT lookup for {} failed: {}", name, failed.getClass().getSimpleName());
            return false;
        } finally {
            if (context != null) {
                try {
                    context.close();
                } catch (NamingException ignored) {
                    // nothing held open
                }
            }
        }
    }

    /** A TXT record as JNDI gives it: its strings, each maybe quoted, joined by spaces (RFC 1035 character-strings). */
    static String unquote(String record) {
        String text = record.strip();
        if (!text.contains("\"")) return text;
        var out = new StringBuilder();
        var matcher = java.util.regex.Pattern.compile("\"((?:[^\"\\\\]|\\\\.)*)\"").matcher(text);
        while (matcher.find()) out.append(matcher.group(1).replace("\\\"", "\"").replace("\\\\", "\\"));
        return out.toString();
    }
}
