-- Review E-29 (D210): sending a firm's element names to bSDD or to the operator's name suggester is the platform's
-- decision before it is the firm's. Each source has a platform switch, off by default: until the platform admin
-- turns it on (after checking bSDD's terms, or the suggester's data protection), an org's `bsddLookup` and
-- `aiNameSuggestions` have no effect and can't be switched on. Orgs that switched them on before keep the setting,
-- which takes effect again once the platform allows it.
ALTER TABLE platform_settings
    ADD COLUMN bsdd_lookup_allowed boolean NOT NULL DEFAULT false,
    ADD COLUMN name_suggestions_allowed boolean NOT NULL DEFAULT false;
