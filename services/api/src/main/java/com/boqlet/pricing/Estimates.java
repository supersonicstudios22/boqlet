package com.boqlet.pricing;

import com.boqlet.api.boq.BoqAccess;
import com.boqlet.api.boq.BoqReadService;
import com.boqlet.api.boq.ExportDataService;
import com.boqlet.contract.model.Run;
import com.boqlet.contract.model.RunLine;
import com.boqlet.contract.model.RunLineCodesValue;
import com.boqlet.contract.model.RunLineOverridden;
import com.boqlet.pricing.EstimateMath.Line;
import com.boqlet.pricing.EstimateMath.Price;
import com.boqlet.pricing.PricingApi.Estimate;
import com.boqlet.pricing.PricingApi.EstimateLine;
import com.boqlet.pricing.PricingApi.PriceSource;
import com.boqlet.pricing.PricingApi.SectionRef;
import com.boqlet.pricing.PricingApi.Totals;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * The firm's estimate of a BoQ (F20 §2, the Pricing tab): the lines of a run, read through the core's read
 * interface (`BoqReadService`, `ExportDataService`), priced from the rate list by item code and unit (D-60). It stores
 * nothing in core tables and changes no quantity, line or classification (BR-02 extended to pricing).
 */
@Service
class Estimates {
    private final PricingAccess access;
    private final BoqReadService read;
    private final ExportDataService exportData;
    private final RateList rates;
    private final PricingSettings settings;

    Estimates(PricingAccess access, BoqReadService read, ExportDataService exportData, RateList rates, PricingSettings settings) {
        this.access = access;
        this.read = read;
        this.exportData = exportData;
        this.rates = rates;
        this.settings = settings;
    }

    /** The working estimate: the working version's current run, rates in force today. */
    public Estimate working(UUID boq, UUID actor) {
        var scope = access.estimate(boq, actor);
        Run run = read.current(boq, actor);
        return compute(scope, run == null ? null : run.getId(), actor, today(), access.canEdit(scope, actor));
    }

    /**
     * The Rate column of a run's working workbook (`CoreModule.workbookRates`): every priced line's rate, for a person
     * who may see the estimate; nothing for anyone else or with the module off for the org.
     */
    Map<String, BigDecimal> workbookRates(UUID actor, UUID boq, UUID run) {
        var scope = access.bill(boq, actor);
        if (!access.seesEstimate(scope)) return Map.of();
        var result = new LinkedHashMap<String, BigDecimal>();
        for (EstimateLine line : compute(scope, run, actor, today(), false).lines()) {
            if (line.rate() != null) result.put(line.lineKey(), new BigDecimal(line.rate()));
        }
        return result;
    }

    Estimate compute(BoqAccess.Scope scope, UUID run, UUID actor, LocalDate date, boolean canEdit) {
        UUID org = scope.project().getOrgId();
        String currency = scope.project().getCurrency();
        int stale = settings.get(org).stalePriceMonths();
        if (run == null) {
            return new Estimate(scope.bill().id(), null, null, null, date, currency, null, Map.of(), canEdit, List.of(), List.of(),
                    new Totals(Map.of(), EstimateMath.text(BigDecimal.ZERO), null, null, 0));
        }
        var data = exportData.forRun(run, actor, null);
        String grouping = data.classifications().isEmpty() ? null : data.classifications().getFirst().getId();
        var lines = lines(data, grouping);
        var inForce = rates.inForce(org, date);
        var prices = new HashMap<String, Price>();
        var otherCurrency = new HashSet<String>();
        for (Line line : lines) {
            if (line.itemCode() == null) continue;
            var entry = inForce.get(new RateList.Key(line.itemCode(), EstimateMath.unitKey(line.unit())));
            if (entry == null) continue;
            if (!sameCurrency(entry.currency(), currency)) {
                otherCurrency.add(line.key());
                continue;
            }
            prices.put(line.key(), new Price(new BigDecimal(entry.rate()), PriceSource.rateList(), entry.validFrom(), false, null));
        }
        var priced = EstimateMath.price(lines, prices, otherCurrency, null, date, stale);
        return new Estimate(scope.bill().id(), null, run, grouping, date, currency, null, Map.of(), canEdit,
                priced.lines(), priced.sections(), priced.totals());
    }

    /** The run's lines as the estimate shows them: position number, item code and sections in the grouping classification. */
    static List<Line> lines(ExportDataService.Data data, String grouping) {
        var result = new ArrayList<Line>(data.rows().size());
        for (RunLine row : data.rows()) {
            RunLineCodesValue code = grouping == null || row.getCodes() == null ? null : row.getCodes().get(grouping);
            var path = new ArrayList<SectionRef>();
            if (code != null && code.getPath() != null) code.getPath().forEach(step -> path.add(new SectionRef(step.getCode(), step.getTitle())));
            String position = data.positionNumbers().get(row.getKey());
            if (position == null) position = row.getPositionNo() == null ? "" : row.getPositionNo();
            BigDecimal quantity = row.getQuantity() == null ? null : row.getQuantity().orElse(null);
            result.add(new Line(row.getKey(), position, code == null ? null : code.getCode(), List.copyOf(path),
                    description(row, code), row.getUnit(), quantity));
        }
        return result;
    }

    /** The line's text as the sheet shows it: an edited description, else the code's item text, else the measured one. */
    static String description(RunLine row, RunLineCodesValue code) {
        RunLineOverridden overridden = row.getOverridden();
        boolean edited = overridden != null && overridden.getFields() != null
                && overridden.getFields().contains(RunLineOverridden.FieldsEnum.DESCRIPTION);
        if (!edited && code != null && code.getText() != null && !code.getText().isBlank()) return code.getText();
        return row.getDescription();
    }

    static boolean sameCurrency(String a, String b) {
        return a != null && b != null && a.strip().equalsIgnoreCase(b.strip());
    }

    static LocalDate today() {
        return LocalDate.now(ZoneOffset.UTC);
    }
}
