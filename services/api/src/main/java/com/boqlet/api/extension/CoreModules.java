package com.boqlet.api.extension;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

@Component
public class CoreModules {
    private static final Logger LOG = LoggerFactory.getLogger(CoreModules.class);
    private final List<CoreModule> installed;
    private final Map<String, CoreModule.EmailTemplate> notifications;
    private final Map<String, CoreModule.EntitlementType> entitlements;
    /** A savepoint around a module's call inside a core transaction, so its failure can't abort the core's work. */
    private TransactionTemplate nested;

    CoreModules(List<CoreModule> modules) {
        var ids = new java.util.HashSet<String>();
        for (var module : modules) {
            if (!module.key().matches("[a-z][a-z0-9_-]*") || !ids.add(module.key())) {
                throw new IllegalArgumentException("Module keys must be unique and lower-case.");
            }
        }
        installed = List.copyOf(modules);
        notifications = register(modules, CoreModule::notificationTemplates);
        entitlements = register(modules, CoreModule::entitlementKeys);
    }

    @Autowired(required = false)
    void transactions(PlatformTransactionManager manager) {
        nested = new TransactionTemplate(manager);
        nested.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
    }

    public List<CoreModule> installed() { return installed; }
    public Map<String, CoreModule.EmailTemplate> emailTemplates() { return notifications; }
    public Map<String, CoreModule.EntitlementType> entitlementKeys() { return entitlements; }

    public Map<String, Map<String, Object>> profile(UUID user) {
        var result = new LinkedHashMap<String, Map<String, Object>>();
        for (var module : installed) {
            var data = new LinkedHashMap<>(module.profile(user));
            String kind = module.accountKind(user);
            if (kind != null) data.put("accountKind", kind);
            if (!data.isEmpty()) result.put(module.key(), data);
        }
        return result;
    }

    /**
     * The modules' rates for a run's workbook (`CoreModule.workbookRates`), the first module's rate per line. A module
     * that fails leaves the column empty: it never fails the core's export (docs/architecture/modules.md).
     */
    public Map<String, BigDecimal> workbookRates(UUID actor, UUID boq, UUID run) {
        var result = new LinkedHashMap<String, BigDecimal>();
        for (var module : installed) {
            try {
                Map<String, BigDecimal> rates = nested == null ? module.workbookRates(actor, boq, run)
                        : nested.execute(status -> module.workbookRates(actor, boq, run));
                if (rates != null) rates.forEach(result::putIfAbsent);
            } catch (RuntimeException failure) {
                LOG.warn("Module {} gave no workbook rates for run {}", module.key(), run, failure);
            }
        }
        return result;
    }

    /** The address a module's invitation token (its SHA-256, hex) was sent to, if a module knows it (`CoreModule.accountInvitation`). */
    public String accountInvitation(String tokenHash) {
        for (var module : installed) {
            String email = module.accountInvitation(tokenHash);
            if (email != null) return email;
        }
        return null;
    }

    /** Every first URL segment the modules' areas take (`CoreModule.reservedSlugs`). */
    public java.util.Set<String> reservedSlugs() {
        var result = new java.util.HashSet<String>();
        for (var module : installed) result.addAll(module.reservedSlugs());
        return java.util.Set.copyOf(result);
    }

    public boolean hasAuditAction(String action) {
        return installed.stream().anyMatch(module -> action.startsWith(module.key() + ".") && module.auditActions().contains(action));
    }

    private static <T> Map<String, T> register(List<CoreModule> modules, Function<CoreModule, Map<String, T>> contributions) {
        var result = new LinkedHashMap<String, T>();
        for (var module : modules) {
            contributions.apply(module).forEach((key, value) -> {
                if (result.putIfAbsent(key, value) != null) throw new IllegalArgumentException("Duplicate module contribution " + key);
            });
        }
        return Map.copyOf(result);
    }
}
