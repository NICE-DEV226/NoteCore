package review

import (
	"context"
	"database/sql"
	"time"

	"notecore/backend/internal/lang"
)

// Scope is what a review session is about: one note, one folder with its
// subfolders, or everything when empty. Someone who picks a note or a folder
// wants to go through it now, so the daily limit of new cards does not apply.
type Scope struct {
	NoteID   string `json:"noteId"`
	FolderID string `json:"folderId"`
	// Since also brings the cards that are not due, each of them once: those
	// last reviewed before this moment (tsFormat), the start of the session.
	Since string `json:"since"`
}

func (sc Scope) everything() bool { return sc.NoteID == "" && sc.FolderID == "" }

// where filters a query on notes n; it starts with AND, or is empty.
func (sc Scope) where() (string, []any) {
	switch {
	case sc.NoteID != "":
		return ` AND n.id = ?`, []any{sc.NoteID}
	case sc.FolderID != "":
		// UNION, not UNION ALL: a loop between folders ends by itself.
		return ` AND n.folder_id IN (
			WITH RECURSIVE inside(id) AS (
				SELECT ?
				UNION
				SELECT f.id FROM folders f JOIN inside ON f.parent_id = inside.id
			) SELECT id FROM inside)`, []any{sc.FolderID}
	}
	return "", nil
}

// Counts sums up the cards of a scope.
type Counts struct {
	Total   int    `json:"total"`
	Due     int    `json:"due"`     // to review today
	New     int    `json:"new"`     // never seen
	Ahead   int    `json:"ahead"`   // learned and not due (with Since: not seen since then)
	NextDue string `json:"nextDue"` // next deadline (RFC 3339) when nothing is due
}

// Count sums up the cards of a scope, without the daily limit of new cards.
func (s *Service) Count(ctx context.Context, scope Scope) (Counts, error) {
	now := s.now().UTC()
	since := scope.Since
	if since == "" {
		since = now.Add(time.Second).Format(tsFormat)
	}
	inScope, args := scope.where()
	var c Counts
	var next sql.NullString
	err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*), COALESCE(SUM(state = 0), 0), 
		       COALESCE(SUM(is_due), 0), COALESCE(SUM(state <> 0 AND NOT is_due AND last_review < ?), 0),
		       MIN(CASE WHEN state <> 0 THEN due END)
		  FROM (SELECT c.state, c.due, c.last_review,
		               (c.state IN (1, 3) AND c.due <= ?) OR (c.state = 2 AND c.due <= ?) AS is_due
		          FROM cards c JOIN notes n ON n.id = c.note_id
		         WHERE c.orphaned_at IS NULL AND n.deleted_at IS NULL`+inScope+`)`,
		append([]any{since, now.Add(learnAhead).Format(tsFormat), endOfDay(now).Format(tsFormat)}, args...)...).
		Scan(&c.Total, &c.New, &c.Due, &c.Ahead, &next)
	if err != nil {
		return c, lang.Errorf("statistics: %w", err)
	}
	if c.Due == 0 && next.Valid {
		c.NextDue = parseTS(next.String).Format(time.RFC3339)
	}
	return c, nil
}
