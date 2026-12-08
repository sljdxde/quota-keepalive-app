package freetokens

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"math"
	"time"

	"qka/internal/engine"
)

type ClaimBadge struct {
	ID            string   `json:"id"`
	Provider      string   `json:"provider"`
	Title         string   `json:"title"`
	Kind          string   `json:"kind"`
	Archived      bool     `json:"archived"`
	CanConfirm    bool     `json:"can_confirm"`
	ClaimedCycle  bool     `json:"claimed_cycle"`
	ObtainedAt    string   `json:"obtained_at,omitempty"`
	LastClaimAt   string   `json:"last_claim_at,omitempty"`
	LastQuantity  *float64 `json:"last_quantity,omitempty"`
	Unit          string   `json:"unit,omitempty"`
	Verified      bool     `json:"verified"`
	CurrentStreak int      `json:"current_streak,omitempty"`
	BestStreak    int      `json:"best_streak,omitempty"`
	Periods       int      `json:"periods,omitempty"`
	Level         int      `json:"level"`
	Progress      float64  `json:"progress"`
	Gap           *float64 `json:"gap,omitempty"`
}

type claimHistory struct {
	ClaimBadge
	days     []string
	cycles   map[string]bool
	estimate *float64
}

func claimCycle(kind string, now time.Time) string {
	date := now.In(engine.Beijing)
	switch kind {
	case "daily":
		return date.Format(time.DateOnly)
	case "weekly":
		offset := (int(date.Weekday()) + 6) % 7
		return date.AddDate(0, 0, -offset).Format(time.DateOnly)
	case "monthly":
		return date.Format("2006-01")
	case "once", "limited", "free":
		return "once"
	}
	return ""
}

func dealCanBeClaimed(deal Deal, now time.Time) bool {
	if claimCycle(deal.Kind, now) == "" {
		return false
	}
	if deal.EndsAt == nil {
		return true
	}
	end, err := time.Parse(time.RFC3339, *deal.EndsAt)
	return err == nil && now.Before(end)
}

// RecordCheckinReceipt accepts only a measured grant. The provider campaign
// has its own identity until an authoritative mapping to an AIHOT deal exists.
func RecordCheckinReceipt(ctx context.Context, db interface {
	ExecContext(context.Context, string, ...any) (sql.Result, error)
}, provider, account, day string, now time.Time, amount float64) error {
	if amount <= 0 || math.IsNaN(amount) || math.IsInf(amount, 0) {
		return nil
	}
	accountScope := fmt.Sprintf("%x", sha256.Sum256([]byte(provider+"\x00"+account)))
	_, err := db.ExecContext(ctx, `
INSERT INTO free_quota_claims(deal_id, account_scope, cycle, day, occurred_at,
    title, provider, kind, verified, quantity, unit)
VALUES (?, ?, ?, ?, ?, ?, ?, 'daily', 1, ?, '供应商原始额度')
ON CONFLICT(deal_id, account_scope, cycle) DO NOTHING`,
		"qka-checkin:"+provider, accountScope, day, day, now.UTC().Format(time.RFC3339),
		"QKA 每日签到", provider, amount)
	return err
}

func projectBadges(ctx context.Context, tx *sql.Tx, deals []DealView, now time.Time) ([]ClaimBadge, int, error) {
	rows, err := tx.QueryContext(ctx, `
SELECT deal_id, provider, title, kind, day, cycle, occurred_at, verified, estimate_yuan, quantity, unit
FROM free_quota_claims WHERE day <= ? ORDER BY day, occurred_at, deal_id`, engine.BeijingDay(now))
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	histories := make(map[string]*claimHistory)
	var order []string
	for rows.Next() {
		var id, provider, title, kind, day, cycle, occurredAt, unit string
		var verified bool
		var estimate, quantity *float64
		if err := rows.Scan(&id, &provider, &title, &kind, &day, &cycle, &occurredAt, &verified, &estimate, &quantity, &unit); err != nil {
			return nil, 0, err
		}
		history := histories[id]
		if history == nil {
			history = &claimHistory{
				ClaimBadge: ClaimBadge{ID: id, Provider: provider, Title: title, Kind: kind, Archived: true, ObtainedAt: occurredAt},
				cycles:     make(map[string]bool), estimate: estimate,
			}
			histories[id] = history
			order = append(order, id)
		}
		if len(history.days) == 0 || history.days[len(history.days)-1] != day {
			history.days = append(history.days, day)
		}
		history.cycles[cycle] = true
		history.Verified = history.Verified || verified
		history.LastClaimAt = occurredAt
		history.LastQuantity, history.Unit = quantity, unit
	}
	if err := rows.Err(); err != nil {
		return nil, 0, err
	}
	distinct := len(histories)
	badges := make([]ClaimBadge, 0, distinct+len(deals))
	for _, deal := range deals {
		history := histories[deal.ID]
		if history == nil {
			history = &claimHistory{}
		}
		history.ID, history.Provider, history.Title, history.Kind = deal.ID, deal.Provider, deal.Title, deal.Kind
		history.Archived = false
		history.ClaimedCycle = history.cycles[claimCycle(deal.Kind, now)]
		history.CanConfirm = !deal.Checkin && !history.ClaimedCycle && dealCanBeClaimed(deal.Deal, now)
		badges = append(badges, badgeProgress(history, now))
		delete(histories, deal.ID)
	}
	for i := len(order) - 1; i >= 0; i-- {
		if history := histories[order[i]]; history != nil {
			badges = append(badges, badgeProgress(history, now))
		}
	}
	return badges, distinct, nil
}

func badgeProgress(history *claimHistory, now time.Time) ClaimBadge {
	badge := history.ClaimBadge
	if badge.ObtainedAt == "" {
		return badge
	}
	thresholds := []float64{0, 10, 15, 30, 100}
	value := 0.0
	switch badge.Kind {
	case "daily":
		var last time.Time
		streak := 0
		for _, day := range history.days {
			date, err := time.ParseInLocation(time.DateOnly, day, engine.Beijing)
			if err != nil {
				continue
			}
			if last.AddDate(0, 0, 1).Equal(date) {
				streak++
			} else {
				streak = 1
			}
			badge.BestStreak = max(badge.BestStreak, streak)
			last = date
		}
		if last.Format(time.DateOnly) >= engine.BeijingDay(now.In(engine.Beijing).AddDate(0, 0, -1)) {
			badge.CurrentStreak = streak
		}
		value = float64(badge.BestStreak)
		thresholds = []float64{0, 2, 7, 15, 30}
	case "monthly":
		badge.Periods = len(history.cycles)
		value = float64(badge.Periods)
		thresholds = []float64{0, 1, 2, 3}
	default:
		if history.estimate != nil {
			value = *history.estimate
		}
	}
	for badge.Level+1 < len(thresholds) && value >= thresholds[badge.Level+1] {
		badge.Level++
	}
	if badge.Level == len(thresholds)-1 {
		badge.Progress = 1
	} else if badge.Kind == "daily" || badge.Kind == "monthly" || history.estimate != nil {
		from, to := thresholds[badge.Level], thresholds[badge.Level+1]
		badge.Progress = (value - from) / (to - from)
		gap := to - value
		badge.Gap = &gap
	}
	return badge
}
