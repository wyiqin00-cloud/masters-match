BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE datasets (
    id text PRIMARY KEY CHECK (id IN ('north-america', 'europe', 'asia-oceania')),
    region_code text NOT NULL CHECK (region_code IN ('north_america', 'europe', 'asia_oceania')),
    source_branch text NOT NULL,
    source_commit text NOT NULL CHECK (source_commit ~ '^[0-9a-f]{40}$'),
    source_system text NOT NULL,
    schema_version text NOT NULL,
    counts jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE source_records (
    id uuid PRIMARY KEY,
    dataset_id text NOT NULL REFERENCES datasets(id),
    collection text NOT NULL,
    external_type text NOT NULL,
    external_key text NOT NULL,
    raw_payload jsonb NOT NULL,
    content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
    publication_status text NOT NULL CHECK (publication_status IN ('formal', 'analysis', 'review', 'archive', 'derived_only')),
    UNIQUE (dataset_id, collection, external_key)
);

CREATE TABLE source_record_links (
    source_record_id uuid NOT NULL REFERENCES source_records(id) ON DELETE CASCADE,
    entity_type text NOT NULL CHECK (entity_type IN ('source', 'institution', 'adminUnit', 'program', 'track', 'credential', 'programCredential', 'intake', 'admissionRoute', 'admissionEvent', 'admissionRule', 'cost', 'evidence', 'analysis', 'caseRecord', 'archivedRecord', 'reviewItem')),
    entity_id uuid NOT NULL,
    PRIMARY KEY (source_record_id, entity_type, entity_id)
);

CREATE TABLE entity_source_records (
    entity_type text NOT NULL CHECK (entity_type IN ('institution', 'adminUnit', 'program', 'track', 'credential', 'programCredential', 'intake', 'admissionRoute', 'admissionEvent', 'admissionRule', 'cost', 'evidence', 'analysis', 'caseRecord', 'archivedRecord', 'reviewItem')),
    entity_id uuid NOT NULL,
    source_record_id uuid NOT NULL REFERENCES source_records(id) ON DELETE CASCADE,
    PRIMARY KEY (entity_type, entity_id, source_record_id)
);

CREATE TABLE institutions (
    id uuid PRIMARY KEY,
    official_name text NOT NULL,
    name_zh text,
    country_or_region text NOT NULL,
    region_codes text[] NOT NULL CHECK (cardinality(region_codes) >= 1),
    details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE admin_units (
    id uuid PRIMARY KEY,
    institution_id uuid NOT NULL REFERENCES institutions(id),
    parent_unit_id uuid REFERENCES admin_units(id),
    official_name text NOT NULL,
    unit_type text NOT NULL CHECK (unit_type IN ('school', 'college', 'department', 'institute', 'center', 'partner', 'other', 'unknown')),
    valid_year integer,
    details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE programs (
    id uuid PRIMARY KEY,
    official_name text NOT NULL,
    degree_level text NOT NULL CHECK (degree_level IN ('master', 'doctorate', 'other', 'unknown')),
    program_type text NOT NULL CHECK (program_type IN ('taught', 'research', 'taught_with_research', 'integrated', 'other', 'unknown')),
    cultivation_path text NOT NULL CHECK (cultivation_path IN ('standard_master', 'direct_bachelor_doctorate', 'integrated_master_doctorate', 'master_to_doctorate', 'other', 'unknown')),
    primary_institution_id uuid REFERENCES institutions(id),
    discipline text,
    career_tracks text[] NOT NULL DEFAULT '{}',
    verification_status text NOT NULL CHECK (verification_status IN ('verified', 'pending', 'conflict', 'unknown')),
    official_url text,
    regional_details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE program_institutions (
    program_id uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    institution_id uuid NOT NULL REFERENCES institutions(id),
    role text NOT NULL CHECK (role IN ('primary', 'administering', 'teaching', 'partner', 'degree_awarding', 'host')),
    PRIMARY KEY (program_id, institution_id, role)
);

CREATE TABLE program_units (
    program_id uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    unit_id uuid NOT NULL REFERENCES admin_units(id),
    role text NOT NULL CHECK (role IN ('admissions', 'teaching', 'administering', 'partner', 'degree_awarding')),
    valid_year integer,
    PRIMARY KEY (program_id, unit_id, role)
);

CREATE TABLE program_majors (
    id uuid PRIMARY KEY,
    program_id uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    name text NOT NULL,
    code text,
    catalog_scheme text NOT NULL CHECK (catalog_scheme IN ('china_catalog', 'international_field', 'other', 'unknown')),
    valid_year integer
);

CREATE TABLE entity_aliases (
    id uuid PRIMARY KEY,
    entity_type text NOT NULL CHECK (entity_type IN ('institution', 'adminUnit', 'program', 'track')),
    entity_id uuid NOT NULL,
    name text NOT NULL,
    name_type text NOT NULL CHECK (name_type IN ('official', 'abbreviation', 'translation', 'search', 'misspelling')),
    language text
);

CREATE TABLE ranking_entries (
    id uuid PRIMARY KEY,
    institution_id uuid NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
    list_name text NOT NULL,
    year integer NOT NULL,
    rank integer CHECK (rank >= 1),
    display_rank text,
    tied boolean NOT NULL,
    listed boolean NOT NULL
);

CREATE TABLE tracks (
    id uuid PRIMARY KEY,
    program_id uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    official_name text NOT NULL,
    track_type text NOT NULL CHECK (track_type IN ('track', 'stream', 'concentration', 'research_area', 'study_option', 'joint_degree', 'other')),
    separate_application text NOT NULL CHECK (separate_application IN ('yes', 'no', 'unknown')),
    selection_stage text,
    valid_year integer
);

CREATE TABLE credentials (
    id uuid PRIMARY KEY,
    official_name text NOT NULL,
    degree_level text NOT NULL CHECK (degree_level IN ('master', 'doctorate', 'other', 'unknown')),
    degree_category text NOT NULL CHECK (degree_category IN ('academic', 'professional', 'other', 'unknown')),
    awarding_institution_id uuid REFERENCES institutions(id)
);

CREATE TABLE intakes (
    id uuid PRIMARY KEY,
    program_id uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    intake_label text NOT NULL,
    academic_year integer,
    start_date text,
    availability_status text NOT NULL CHECK (availability_status IN ('open', 'closed', 'not_published', 'verify_current_portal', 'unknown')),
    duration_months numeric CHECK (duration_months > 0),
    attendance_mode text,
    teaching_language text,
    campus_text text,
    curriculum jsonb NOT NULL DEFAULT '{}'::jsonb,
    outcomes jsonb NOT NULL DEFAULT '{}'::jsonb,
    regional_details jsonb NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE (id, program_id)
);

CREATE TABLE program_credentials (
    id uuid PRIMARY KEY,
    program_id uuid NOT NULL REFERENCES programs(id),
    credential_id uuid NOT NULL REFERENCES credentials(id),
    intake_id uuid REFERENCES intakes(id),
    award_type text NOT NULL CHECK (award_type IN ('single', 'double', 'joint', 'certificate', 'unknown')),
    conditions text
);

CREATE TABLE intake_funding (
    id uuid PRIMARY KEY,
    intake_id uuid NOT NULL REFERENCES intakes(id) ON DELETE CASCADE,
    funding_type text NOT NULL CHECK (funding_type IN ('scholarship', 'fellowship', 'assistantship', 'tuition_waiver', 'stipend', 'other', 'unknown')),
    summary text NOT NULL,
    amount numeric,
    currency text,
    duration text,
    conditions text
);

CREATE TABLE admission_routes (
    id uuid PRIMARY KEY,
    intake_id uuid NOT NULL REFERENCES intakes(id) ON DELETE CASCADE,
    route_type text NOT NULL CHECK (route_type IN ('recommendation_exemption', 'national_exam', 'application_assessment', 'direct_application', 'international_application', 'other', 'unknown')),
    official_name text NOT NULL,
    cultivation_path text NOT NULL CHECK (cultivation_path IN ('standard_master', 'direct_bachelor_doctorate', 'integrated_master_doctorate', 'master_to_doctorate', 'other', 'unknown')),
    bachelor_entry_status text NOT NULL CHECK (bachelor_entry_status IN ('explicit', 'exception', 'not_allowed', 'unknown', 'not_applicable')),
    applicant_groups jsonb NOT NULL DEFAULT '[]'::jsonb,
    verification_status text NOT NULL CHECK (verification_status IN ('verified', 'pending', 'conflict', 'unknown')),
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE (id, intake_id)
);

CREATE TABLE admission_route_tracks (
    route_id uuid NOT NULL REFERENCES admission_routes(id) ON DELETE CASCADE,
    track_id uuid NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
    PRIMARY KEY (route_id, track_id)
);

CREATE TABLE admission_events (
    id uuid PRIMARY KEY,
    route_id uuid NOT NULL REFERENCES admission_routes(id) ON DELETE CASCADE,
    event_type text NOT NULL CHECK (event_type IN ('application_round', 'summer_camp', 'pre_recommendation', 'written_exam', 'interview', 'material_submission', 'deposit', 'enrollment', 'other')),
    label text NOT NULL,
    starts_at text,
    deadline_at text,
    date_precision text NOT NULL CHECK (date_precision IN ('date', 'minute', 'unknown')),
    time_zone text,
    selection_effect text
);

CREATE TABLE admission_rules (
    id uuid PRIMARY KEY,
    intake_id uuid NOT NULL REFERENCES intakes(id) ON DELETE CASCADE,
    route_id uuid,
    track_id uuid REFERENCES tracks(id),
    applicant_group text,
    category text NOT NULL,
    student_field text,
    rule_strength text NOT NULL CHECK (rule_strength IN ('official_hard', 'official_preference', 'official_history', 'third_party_case', 'insider', 'informational')),
    value_status text NOT NULL CHECK (value_status IN ('published', 'published_minimum', 'qualitative_only', 'not_published', 'not_applicable', 'none_required', 'missing', 'pending_verification', 'unknown')),
    operator text,
    value_number numeric,
    value_text text,
    value_unit text,
    scale text,
    alternative_group text,
    alternative_option text,
    exceptions text NOT NULL DEFAULT '',
    applicability text NOT NULL,
    stage text NOT NULL,
    system_action text NOT NULL,
    provisional boolean NOT NULL,
    reconciliation_status text NOT NULL CHECK (reconciliation_status IN ('consistent', 'conflict', 'snapshot_review', 'retained', 'not_applicable', 'unknown')),
    review_status text NOT NULL CHECK (review_status IN ('approved', 'pending', 'rejected')),
    executable boolean NOT NULL,
    narrative text NOT NULL,
    FOREIGN KEY (route_id, intake_id) REFERENCES admission_routes(id, intake_id),
    CHECK (
        executable = false
        OR (
            rule_strength = 'official_hard'
            AND review_status = 'approved'
            AND provisional = false
            AND reconciliation_status NOT IN ('conflict', 'snapshot_review')
        )
    )
);

CREATE TABLE costs (
    id uuid PRIMARY KEY,
    intake_id uuid NOT NULL REFERENCES intakes(id) ON DELETE CASCADE,
    route_id uuid,
    cost_type text NOT NULL CHECK (cost_type IN ('tuition', 'application_fee', 'living', 'housing', 'health_insurance', 'total_budget', 'deposit', 'scholarship', 'stipend', 'other')),
    amount_min numeric,
    amount_max numeric,
    currency text,
    period text NOT NULL CHECK (period IN ('total', 'year', 'term', 'month', 'credit', 'course', 'one_off', 'unknown')),
    academic_year text,
    is_estimate boolean NOT NULL,
    original_text text NOT NULL,
    fx jsonb,
    applicant_group text,
    amount_status text NOT NULL CHECK (amount_status IN ('published', 'published_minimum', 'qualitative_only', 'not_published', 'not_applicable', 'none_required', 'missing', 'pending_verification', 'unknown')),
    label text NOT NULL,
    FOREIGN KEY (route_id, intake_id) REFERENCES admission_routes(id, intake_id),
    CHECK (amount_max IS NULL OR amount_min IS NULL OR amount_max >= amount_min)
);

CREATE TABLE sources (
    id uuid PRIMARY KEY,
    url text NOT NULL UNIQUE,
    host text NOT NULL,
    external_ids text[] NOT NULL DEFAULT '{}',
    title text,
    source_type text NOT NULL CHECK (source_type IN ('official', 'third_party', 'insider', 'ranking', 'other')),
    published_at text,
    checked_at text,
    details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE evidence (
    id uuid PRIMARY KEY,
    source_id uuid NOT NULL REFERENCES sources(id),
    excerpt text NOT NULL,
    locator text,
    original_language text,
    verification_status text NOT NULL CHECK (verification_status IN ('verified', 'pending', 'conflict', 'unknown')),
    checked_at text
);

CREATE TABLE program_analyses (
    id uuid PRIMARY KEY,
    program_id uuid NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
    intake_id uuid REFERENCES intakes(id),
    analysis_type text NOT NULL CHECK (analysis_type IN ('lingnan_fit', 'preparation', 'risk', 'recommendation', 'other')),
    content text NOT NULL,
    basis text NOT NULL,
    author_type text NOT NULL CHECK (author_type IN ('human', 'rule', 'ai', 'source')),
    review_status text NOT NULL CHECK (review_status IN ('approved', 'pending', 'rejected'))
);

CREATE TABLE case_records (
    id uuid PRIMARY KEY,
    institution_id uuid REFERENCES institutions(id),
    program_id uuid REFERENCES programs(id),
    candidate_program_id uuid REFERENCES programs(id),
    evidence_type text NOT NULL,
    evidence_class text NOT NULL CHECK (evidence_class IN ('official_history', 'public_progression', 'third_party_case', 'partnership', 'insider', 'other')),
    verification_status text NOT NULL CHECK (verification_status IN ('verified', 'pending', 'conflict', 'unknown')),
    summary text NOT NULL,
    background_details jsonb NOT NULL DEFAULT '{}'::jsonb,
    overlap_case_ids uuid[] NOT NULL DEFAULT '{}',
    source_ids uuid[] NOT NULL DEFAULT '{}',
    CHECK (candidate_program_id IS NULL OR program_id IS NULL)
);

CREATE TABLE archived_records (
    id uuid PRIMARY KEY,
    dataset_id text NOT NULL REFERENCES datasets(id),
    category text NOT NULL,
    reason text NOT NULL,
    school_name text NOT NULL,
    program_name text NOT NULL,
    replacement_program_id uuid REFERENCES programs(id),
    source_ids uuid[] NOT NULL DEFAULT '{}',
    raw_status text NOT NULL
);

CREATE TABLE review_items (
    id uuid PRIMARY KEY,
    dataset_id text NOT NULL REFERENCES datasets(id),
    category text NOT NULL,
    reason text NOT NULL,
    candidate_entity_links jsonb NOT NULL DEFAULT '[]'::jsonb,
    status text NOT NULL CHECK (status IN ('open', 'resolved')),
    details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE retrieval_chunks (
    id uuid PRIMARY KEY,
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    intake_id uuid REFERENCES intakes(id),
    route_id uuid REFERENCES admission_routes(id),
    section text NOT NULL,
    title text NOT NULL,
    text text NOT NULL,
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_active boolean NOT NULL,
    content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$')
);

CREATE VIEW published_programs AS
SELECT p.*
FROM programs p
WHERE EXISTS (
    SELECT 1
    FROM source_record_links srl
    JOIN source_records sr ON sr.id = srl.source_record_id
    WHERE srl.entity_type = 'program'
      AND srl.entity_id = p.id
      AND sr.publication_status = 'formal'
);

CREATE INDEX source_records_publication_idx ON source_records(publication_status, dataset_id);
CREATE INDEX source_record_links_entity_idx ON source_record_links(entity_type, entity_id);
CREATE INDEX entity_source_records_entity_idx ON entity_source_records(entity_type, entity_id);
CREATE INDEX institutions_country_idx ON institutions(country_or_region);
CREATE INDEX institutions_region_codes_idx ON institutions USING gin(region_codes);
CREATE INDEX admin_units_institution_parent_idx ON admin_units(institution_id, parent_unit_id);
CREATE INDEX programs_degree_idx ON programs(degree_level, cultivation_path, program_type);
CREATE INDEX programs_primary_institution_idx ON programs(primary_institution_id);
CREATE INDEX programs_career_tracks_idx ON programs USING gin(career_tracks);
CREATE INDEX program_institutions_institution_idx ON program_institutions(institution_id, program_id);
CREATE INDEX program_units_unit_idx ON program_units(unit_id, program_id);
CREATE INDEX program_majors_code_idx ON program_majors(code, valid_year);
CREATE INDEX entity_aliases_lookup_idx ON entity_aliases(entity_type, entity_id);
CREATE INDEX entity_aliases_name_trgm_idx ON entity_aliases USING gin(name gin_trgm_ops);
CREATE INDEX ranking_entries_institution_idx ON ranking_entries(institution_id, list_name, year);
CREATE INDEX tracks_program_idx ON tracks(program_id, valid_year);
CREATE INDEX program_credentials_program_idx ON program_credentials(program_id, intake_id);
CREATE INDEX intakes_program_year_idx ON intakes(program_id, academic_year, availability_status);
CREATE INDEX intakes_duration_idx ON intakes(duration_months);
CREATE INDEX intake_funding_intake_idx ON intake_funding(intake_id, funding_type);
CREATE INDEX admission_routes_intake_type_idx ON admission_routes(intake_id, route_type, bachelor_entry_status);
CREATE INDEX admission_route_tracks_track_idx ON admission_route_tracks(track_id, route_id);
CREATE INDEX admission_events_route_deadline_idx ON admission_events(route_id, deadline_at);
CREATE INDEX admission_rules_scope_idx ON admission_rules(intake_id, route_id, track_id);
CREATE INDEX admission_rules_executable_idx ON admission_rules(executable, review_status, provisional);
CREATE INDEX costs_intake_type_idx ON costs(intake_id, cost_type, currency);
CREATE INDEX costs_route_idx ON costs(route_id, intake_id, cost_type);
CREATE INDEX costs_amount_idx ON costs(amount_min, amount_max);
CREATE INDEX evidence_source_idx ON evidence(source_id);
CREATE INDEX program_analyses_program_idx ON program_analyses(program_id, intake_id, analysis_type);
CREATE INDEX case_records_program_idx ON case_records(program_id, candidate_program_id);
CREATE INDEX archived_records_dataset_idx ON archived_records(dataset_id, category);
CREATE INDEX review_items_dataset_status_idx ON review_items(dataset_id, status, category);
CREATE INDEX retrieval_chunks_entity_idx ON retrieval_chunks(entity_type, entity_id, is_active);

COMMIT;
