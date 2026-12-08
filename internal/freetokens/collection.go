package freetokens

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"qka/internal/engine"
	"qka/internal/tokenspeed"
)

const gymRuleVersion = "v3.1"
const maxPlausibleHistoryPeak = 1000.0

type GymRule struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Pets        []string `json:"pets"`
	Claims      int      `json:"claims,omitempty"`
	Tokens      int64    `json:"tokens,omitempty"`
	Speed       float64  `json:"speed,omitempty"`
}

var regularGyms = []GymRule{
	{ID: "leaf", Name: "叶之道馆", Description: "成长之章", Pets: []string{"bulbasaur"}, Claims: 1, Tokens: 100_000, Speed: 5},
	{ID: "flame", Name: "焰之道馆", Description: "探索之章", Pets: []string{"charmander"}, Claims: 3, Tokens: 300_000, Speed: 10},
	{ID: "tide", Name: "潮之道馆", Description: "流转之章", Pets: []string{"squirtle"}, Claims: 5, Tokens: 1_000_000, Speed: 15},
	{ID: "spark", Name: "雷之道馆", Description: "闪耀之章", Pets: []string{"pikachu"}, Claims: 8, Tokens: 3_000_000, Speed: 20},
	{ID: "shadow", Name: "影之道馆", Description: "幻影之章", Pets: []string{"gengar"}, Claims: 12, Tokens: 5_000_000, Speed: 25},
	{ID: "earth", Name: "岩之道馆", Description: "多元之章", Pets: []string{"eevee"}, Claims: 16, Tokens: 10_000_000, Speed: 35},
	{ID: "dream", Name: "梦之道馆", Description: "从容之章", Pets: []string{"snorlax"}, Claims: 20, Tokens: 20_000_000, Speed: 45},
	{ID: "dragon", Name: "龙之道馆", Description: "远行之章", Pets: []string{"dragonite"}, Claims: 24, Tokens: 50_000_000, Speed: 60},
}

var hiddenGyms = []GymRule{
	{ID: "rocket", Name: "火箭队秘馆", Description: "集结之章", Pets: []string{"jessie", "james"}},
	{ID: "cat", Name: "喵喵秘馆", Description: "意外之章", Pets: []string{"meowth"}},
}

type Gym struct {
	GymRule
	EarnedAt string  `json:"earned_at,omitempty"`
	Path     string  `json:"path,omitempty"`
	Evidence float64 `json:"evidence,omitempty"`
}

type LocalStats struct {
	ClaimDayCents    *int64   `json:"claim_day_cents"`
	ClaimAllCents    *int64   `json:"claim_all_cents"`
	ClaimDayUnpriced int      `json:"claim_day_unpriced"`
	ClaimAllUnpriced int      `json:"claim_all_unpriced"`
	TokensDay        *int64   `json:"tokens_day"`
	TokensAll        *int64   `json:"tokens_all"`
	SpeedDay         *float64 `json:"speed_day"`
	SpeedPeakDay     *float64 `json:"speed_peak_day"`
	SpeedBest        *float64 `json:"speed_best"`
	SpeedSamples     int      `json:"speed_samples"`
	SpeedOutput      int64    `json:"speed_output"`
	CoverageStart    string   `json:"coverage_start,omitempty"`
	CoverageEnd      string   `json:"coverage_end,omitempty"`
}

type DailyTokenUsage struct {
	Day          string  `json:"day"`
	Tokens       int64   `json:"tokens"`
	OutputTokens int64   `json:"output_tokens"`
	GenerationMS int64   `json:"generation_ms"`
	SpeedSamples int     `json:"speed_samples"`
	PeakSpeed    float64 `json:"peak_speed"`
}

type DailyClaimUsage struct {
	Day      string `json:"day"`
	Cents    *int64 `json:"cents"`
	Priced   int    `json:"priced"`
	Unpriced int    `json:"unpriced"`
}

type Leaderboard struct {
	Day          string            `json:"day"`
	Stats        LocalStats        `json:"stats"`
	History      []DailyTokenUsage `json:"history"`
	ClaimHistory []DailyClaimUsage `json:"claim_history"`
}

type Collection struct {
	Day            string       `json:"day"`
	Badges         []ClaimBadge `json:"badges"`
	Gyms           []Gym        `json:"gyms"`
	DistinctClaims int          `json:"distinct_claims"`
	RegularEarned  int          `json:"regular_earned"`
	RocketRevealed bool         `json:"rocket_revealed"`
	Stats          LocalStats   `json:"stats"`
}

type CollectionStore struct {
	db *sql.DB
}

func NewCollectionStore(db *sql.DB) *CollectionStore {
	return &CollectionStore{db: db}
}

func (s *CollectionStore) SaveUsageSamples(ctx context.Context, samples []tokenspeed.UsageSample) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	stmt, err := tx.PrepareContext(ctx, `
INSERT INTO free_quota_token_samples(id, day, tokens, output_tokens, generation_ms)
VALUES (?, ?, ?, ?, ?)
ON CONFLICT(id) DO UPDATE SET day = excluded.day, tokens = excluded.tokens,
    output_tokens = excluded.output_tokens, generation_ms = excluded.generation_ms
WHERE day <> excluded.day OR tokens <> excluded.tokens OR output_tokens <> excluded.output_tokens
    OR generation_ms <> excluded.generation_ms`)
	if err != nil {
		return err
	}
	defer stmt.Close()
	for _, sample := range samples {
		if _, err := stmt.ExecContext(ctx, sample.ID, sample.Day, sample.Tokens, sample.OutputTokens, sample.GenerationMS); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *CollectionStore) Leaderboard(ctx context.Context, now time.Time) (Leaderboard, error) {
	day := engine.BeijingDay(now)
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return Leaderboard{}, err
	}
	defer tx.Rollback()
	stats, history, claims, err := readLocalStats(ctx, tx, day)
	if err != nil {
		return Leaderboard{}, err
	}
	return Leaderboard{Day: day, Stats: stats, History: history, ClaimHistory: claims}, tx.Commit()
}

func (s *CollectionStore) Snapshot(ctx context.Context, deals []DealView, now time.Time) (Collection, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Collection{}, err
	}
	defer tx.Rollback()
	// Take SQLite's writer lock before reading the evidence used to issue awards.
	if _, err := tx.ExecContext(ctx, `UPDATE free_quota_gym_awards SET earned_at = earned_at WHERE 0`); err != nil {
		return Collection{}, err
	}
	view, err := projectCollection(ctx, tx, deals, now)
	if err != nil {
		return Collection{}, err
	}
	return view, tx.Commit()
}

func projectCollection(ctx context.Context, tx *sql.Tx, deals []DealView, now time.Time) (Collection, error) {
	view := Collection{Day: engine.BeijingDay(now)}
	var err error
	view.Badges, view.DistinctClaims, err = projectBadges(ctx, tx, deals, now)
	if err != nil {
		return Collection{}, err
	}
	view.Stats, _, _, err = readLocalStats(ctx, tx, view.Day)
	if err != nil {
		return Collection{}, err
	}
	if err := projectGyms(ctx, tx, &view, now.UTC().Format(time.RFC3339)); err != nil {
		return Collection{}, err
	}
	return view, nil
}

func readLocalStats(ctx context.Context, tx *sql.Tx, day string) (LocalStats, []DailyTokenUsage, []DailyClaimUsage, error) {
	var stats LocalStats
	err := tx.QueryRowContext(ctx, `
SELECT SUM(CASE WHEN day = ? THEN credited_cents END), SUM(credited_cents),
       COUNT(CASE WHEN day = ? AND credited_cents IS NULL THEN 1 END),
       COUNT(CASE WHEN credited_cents IS NULL THEN 1 END)
FROM free_quota_claims WHERE verified = 1 AND day <= ?`, day, day, day).Scan(
		&stats.ClaimDayCents, &stats.ClaimAllCents, &stats.ClaimDayUnpriced, &stats.ClaimAllUnpriced)
	if err != nil {
		return stats, nil, nil, err
	}
	rows, err := tx.QueryContext(ctx, `
SELECT day, SUM(tokens),
       SUM(CASE WHEN generation_ms > 0 AND output_tokens > 0
                     AND output_tokens * 1000.0 / generation_ms <= ?
                THEN output_tokens ELSE 0 END),
       SUM(CASE WHEN generation_ms > 0 AND output_tokens > 0
                     AND output_tokens * 1000.0 / generation_ms <= ?
                THEN generation_ms ELSE 0 END),
       COUNT(CASE WHEN generation_ms > 0 AND output_tokens > 0
                       AND output_tokens * 1000.0 / generation_ms <= ?
                  THEN 1 END),
       MAX(CASE WHEN generation_ms > 0 AND output_tokens > 0
                     AND output_tokens * 1000.0 / generation_ms <= ?
                THEN output_tokens * 1000.0 / generation_ms ELSE 0 END)
FROM free_quota_token_samples WHERE day <= ? GROUP BY day ORDER BY day`,
		maxPlausibleHistoryPeak,
		maxPlausibleHistoryPeak,
		maxPlausibleHistoryPeak,
		maxPlausibleHistoryPeak,
		day)
	if err != nil {
		return stats, nil, nil, err
	}
	var total int64
	var history []DailyTokenUsage
	for rows.Next() {
		var date string
		var tokens, output, duration int64
		var count int
		var peak float64
		if err := rows.Scan(&date, &tokens, &output, &duration, &count, &peak); err != nil {
			rows.Close()
			return stats, nil, nil, err
		}
		if stats.CoverageStart == "" {
			stats.CoverageStart = date
		}
		stats.CoverageEnd = date
		total += tokens
		validPeak := 0.0
		if count >= 3 && output >= 1000 && peak > 0 {
			validPeak = peak
		}
		history = append(history, DailyTokenUsage{
			Day: date, Tokens: tokens, OutputTokens: output, GenerationMS: duration,
			SpeedSamples: count, PeakSpeed: validPeak,
		})
		if date == day {
			stats.TokensDay = &tokens
			stats.SpeedSamples = count
			stats.SpeedOutput = output
		}
		if validPeak > 0 {
			speed := validPeak
			if date == day {
				value := validPeak
				stats.SpeedPeakDay = &value
				stats.SpeedDay = &speed
			}
			if stats.SpeedBest == nil || speed > *stats.SpeedBest {
				stats.SpeedBest = &speed
			}
		}
	}
	if stats.CoverageStart != "" {
		stats.TokensAll = &total
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return stats, nil, nil, err
	}
	if err := rows.Close(); err != nil {
		return stats, nil, nil, err
	}
	claimRows, err := tx.QueryContext(ctx, `
SELECT day, SUM(credited_cents),
       COUNT(CASE WHEN credited_cents IS NOT NULL THEN 1 END),
       COUNT(CASE WHEN credited_cents IS NULL THEN 1 END)
FROM free_quota_claims WHERE verified = 1 AND day <= ? GROUP BY day ORDER BY day`, day)
	if err != nil {
		return stats, nil, nil, err
	}
	defer claimRows.Close()
	var claims []DailyClaimUsage
	for claimRows.Next() {
		var claimDay string
		var cents sql.NullInt64
		var priced int
		var unpriced int
		if err := claimRows.Scan(&claimDay, &cents, &priced, &unpriced); err != nil {
			return stats, nil, nil, err
		}
		var value *int64
		if cents.Valid {
			amount := cents.Int64
			value = &amount
		}
		claims = append(claims, DailyClaimUsage{Day: claimDay, Cents: value, Priced: priced, Unpriced: unpriced})
	}
	return stats, history, claims, claimRows.Err()
}

func projectGyms(ctx context.Context, tx *sql.Tx, view *Collection, now string) error {
	awards := make(map[string]Gym)
	rows, err := tx.QueryContext(ctx, `SELECT gym_id, earned_at, path, metric FROM free_quota_gym_awards`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var award Gym
		if err := rows.Scan(&award.ID, &award.EarnedAt, &award.Path, &award.Evidence); err != nil {
			rows.Close()
			return err
		}
		awards[award.ID] = award
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}

	grant := func(rule GymRule, path string, evidence float64) error {
		award := awards[rule.ID]
		award.GymRule = rule
		if award.EarnedAt == "" && path != "" {
			_, err := tx.ExecContext(ctx, `
INSERT INTO free_quota_gym_awards(gym_id, rule_version, earned_at, path, metric)
VALUES (?, ?, ?, ?, ?)`, rule.ID, gymRuleVersion, now, path, evidence)
			if err != nil {
				return err
			}
			award.EarnedAt, award.Path, award.Evidence = now, path, evidence
		}
		view.Gyms = append(view.Gyms, award)
		return nil
	}
	for _, rule := range regularGyms {
		var path string
		var evidence float64
		switch {
		case view.DistinctClaims >= rule.Claims:
			path, evidence = "claims", float64(view.DistinctClaims)
		case view.Stats.TokensAll != nil && *view.Stats.TokensAll >= rule.Tokens:
			path, evidence = "tokens", float64(*view.Stats.TokensAll)
		case view.Stats.SpeedBest != nil && *view.Stats.SpeedBest >= rule.Speed:
			path, evidence = "speed", *view.Stats.SpeedBest
		}
		if err := grant(rule, path, evidence); err != nil {
			return err
		}
		if view.Gyms[len(view.Gyms)-1].EarnedAt != "" {
			view.RegularEarned++
		}
	}
	for _, rule := range hiddenGyms {
		path := ""
		if view.RegularEarned == len(regularGyms) {
			path = "gyms"
		}
		if err := grant(rule, path, float64(view.RegularEarned)); err != nil {
			return err
		}
	}
	return tx.QueryRowContext(ctx, `
SELECT EXISTS(SELECT 1 FROM free_quota_rocket_reveal WHERE id = 1)`).Scan(&view.RocketRevealed)
}

func (s *CollectionStore) RevealRocket(ctx context.Context, now time.Time) error {
	result, err := s.db.ExecContext(ctx, `
INSERT INTO free_quota_rocket_reveal(id, revealed_at)
SELECT 1, ? WHERE (SELECT COUNT(*) FROM free_quota_gym_awards WHERE gym_id IN ('rocket', 'cat')) = 2
ON CONFLICT(id) DO UPDATE SET revealed_at = revealed_at`, now.UTC().Format(time.RFC3339))
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if count == 0 {
		return errors.New("完成八座常规道馆后可查看彩蛋")
	}
	return nil
}

// ConfirmExternalClaim trusts the latest cached deal, not fields supplied by the UI.
func (s *CollectionStore) ConfirmExternalClaim(ctx context.Context, snapshot Snapshot, id string, now time.Time) error {
	for _, deal := range snapshot.Deals {
		if deal.ID != id {
			continue
		}
		if mapping, ok := LookupProvider(deal.Provider); ok && mapping.Checkin {
			return errors.New("请通过 QKA 签到核验此活动")
		}
		if !dealCanBeClaimed(deal, now) {
			return errors.New("活动已结束或领取周期无法确认")
		}
		tx, err := s.db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		var estimate *float64
		if deal.Counted && deal.Yuan != nil && *deal.Yuan > 0 {
			estimate = deal.Yuan
		}
		_, err = tx.ExecContext(ctx, `
INSERT INTO free_quota_claims(deal_id, account_scope, cycle, day, occurred_at, title, provider,
    kind, verified, estimate_yuan)
VALUES (?, 'local', ?, ?, ?, ?, ?, ?, 0, ?)
ON CONFLICT(deal_id, account_scope, cycle) DO NOTHING`, deal.ID, claimCycle(deal.Kind, now),
			engine.BeijingDay(now), now.UTC().Format(time.RFC3339), deal.Title, deal.Provider, deal.Kind, estimate)
		if err != nil {
			return err
		}
		if _, err := projectCollection(ctx, tx, nil, now); err != nil {
			return err
		}
		return tx.Commit()
	}
	return errors.New("活动已下架，请刷新额度列表")
}
