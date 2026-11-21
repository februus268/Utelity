-- Normalized source events and their current DRL review status.
CREATE TABLE events (
    source text NOT NULL CHECK (btrim(source) <> ''),
    source_event_id text NOT NULL CHECK (btrim(source_event_id) <> ''),
    title text NOT NULL CHECK (btrim(title) <> ''),
    approved boolean NOT NULL,
    active boolean NOT NULL,
    announcement_url text,
    registration_starts_at timestamptz,
    registration_ends_at timestamptz,
    event_starts_at timestamptz,
    event_ends_at timestamptz,
    source_updated_at timestamptz,
    benefit_evidence text,

    review_status text NOT NULL DEFAULT 'needs_review'
        CHECK (review_status IN ('needs_review', 'verified', 'rejected')),

    -- Last manual review. Keep it when an event returns to needs_review.
    reviewed_by text,
    reviewed_at timestamptz,
    review_evidence text,

    PRIMARY KEY (source, source_event_id),

    CONSTRAINT events_manual_review_complete CHECK (
        (reviewed_by IS NULL AND reviewed_at IS NULL AND review_evidence IS NULL)
        OR (
            reviewed_by IS NOT NULL AND btrim(reviewed_by) <> ''
            AND reviewed_at IS NOT NULL
            AND review_evidence IS NOT NULL AND btrim(review_evidence) <> ''
        )
    ),
    CONSTRAINT events_verified_requires_manual_review CHECK (
        review_status <> 'verified' OR reviewed_at IS NOT NULL
    )
);

CREATE FUNCTION invalidate_event_review_on_benefit_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.review_status := 'needs_review';
    RETURN NEW;
END;
$$;

-- Retain the last manual review for comparison while the event awaits re-review.
CREATE TRIGGER events_recheck_changed_benefits
BEFORE UPDATE OF benefit_evidence ON events
FOR EACH ROW
WHEN (
    OLD.review_status = 'verified'
    AND OLD.benefit_evidence IS DISTINCT FROM NEW.benefit_evidence
)
EXECUTE FUNCTION invalidate_event_review_on_benefit_change();
