package freetokens

import (
	"context"
	"fmt"
	"sync"
	"testing"
	"time"

	"qka/internal/store"
	"qka/internal/tokenspeed"
)

func openCollection(t *testing.T) (*CollectionStore, string) {
	t.Helper()
	dir := t.TempDir()
	db, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return NewCollectionStore(db.DB()), dir
}

func snapshotCollection(t *testing.T, collection *CollectionStore, deals []DealView, now time.Time) Collection {
	t.Helper()
	view, err := collection.Snapshot(context.Background(), deals, now)
	if err != nil {
		t.Fatal(err)
	}
	return view
}

func TestExternalClaimsDeduplicateAndKeepHistoricalBadges(t *testing.T) {
	ctx := context.Background()
	collection, dir := openCollection(t)
	now := time.Date(2026, 12, 3, 15, 59, 0, 0, time.UTC)
	nine, twelve := 9.0, 12.0
	ended := now.Format(time.RFC3339)
	deals := []Deal{
		{ID: "daily", Kind: "daily", Title: "Daily"},
		{ID: "nine", Kind: "once", Counted: true, Yuan: &nine},
		{ID: "twelve", Kind: "once", Counted: true, Yuan: &twelve},
		{ID: "ended", Kind: "limited", EndsAt: &ended},
		{ID: "native", Kind: "daily", Provider: "腾讯 WorkBuddy"},
	}
	source := Snapshot{Deals: deals}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Go(func() {
			if err := collection.ConfirmExternalClaim(ctx, source, "daily", now); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	for _, id := range []string{"nine", "twelve"} {
		if err := collection.ConfirmExternalClaim(ctx, source, id, now); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"ended", "native", "missing"} {
		if err := collection.ConfirmExternalClaim(ctx, source, id, now); err == nil {
			t.Fatalf("unexpected confirmation: %s", id)
		}
	}
	nextDay := now.Add(time.Minute)
	if err := collection.ConfirmExternalClaim(ctx, source, "daily", nextDay); err != nil {
		t.Fatal(err)
	}
	view := snapshotCollection(t, collection, Classify(source, nil, nil).Deals, nextDay)
	if view.DistinctClaims != 3 || view.RegularEarned != 2 || view.Stats.ClaimAllCents != nil {
		t.Fatalf("unexpected collection: %+v", view)
	}
	if daily := view.Badges[0]; daily.BestStreak != 2 || daily.CurrentStreak != 2 ||
		daily.Level != 1 || !daily.ClaimedCycle || daily.CanConfirm {
		t.Fatalf("unexpected daily badge: %+v", daily)
	}
	for i, want := range []float64{.9, .4} {
		if badge := view.Badges[i+1]; badge.Progress != want || badge.CanConfirm {
			t.Fatalf("unexpected estimated badge: %+v", badge)
		}
	}

	reopened, err := store.Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	view = snapshotCollection(t, NewCollectionStore(reopened.DB()), nil, now.AddDate(0, 0, 4))
	if len(view.Badges) != 3 || view.RegularEarned != 2 {
		t.Fatalf("historical collection: %+v", view)
	}
	for _, badge := range view.Badges {
		if !badge.Archived || (badge.ID == "daily" && (badge.BestStreak != 2 || badge.CurrentStreak != 0)) {
			t.Fatalf("archived badge: %+v", badge)
		}
	}
}

func TestMonthlyBadgeHasOneClaimPerPeriodAndNoDiamond(t *testing.T) {
	collection, _ := openCollection(t)
	ctx := context.Background()
	source := Snapshot{Deals: []Deal{{ID: "month", Kind: "monthly"}}}
	now := time.Date(2026, 9, 1, 4, 0, 0, 0, time.UTC)
	for i := 0; i < 5; i++ {
		date := now.AddDate(0, i, 0)
		for _, at := range []time.Time{date, date.AddDate(0, 0, 8)} {
			if err := collection.ConfirmExternalClaim(ctx, source, "month", at); err != nil {
				t.Fatal(err)
			}
		}
		view := snapshotCollection(t, collection, Classify(source, nil, nil).Deals, date)
		want := min(i+1, 3)
		if badge := view.Badges[0]; badge.Level != want || badge.Periods != i+1 {
			t.Fatalf("month %d: %+v", i+1, badge)
		}
	}
}

func TestLocalStatsUnlockOnceAndKeepAwardsAfterDataChanges(t *testing.T) {
	ctx := context.Background()
	collection, _ := openCollection(t)
	now := time.Date(2026, 12, 3, 3, 0, 0, 0, time.UTC)
	if err := collection.RevealRocket(ctx, now); err == nil {
		t.Fatal("revealed while locked")
	}
	for i := 0; i < 3; i++ {
		if err := RecordCheckinReceipt(ctx, collection.db, "provider", "account", "2026-12-03", now, 5); err != nil {
			t.Fatal(err)
		}
	}
	samples := []tokenspeed.UsageSample{
		{ID: "1", Day: "2026-12-03", Tokens: 1000, OutputTokens: 300, GenerationMS: 5000},
		{ID: "2", Day: "2026-12-03", Tokens: 1000, OutputTokens: 300, GenerationMS: 5000},
		{ID: "3", Day: "2026-12-03", Tokens: 1000, OutputTokens: 600, GenerationMS: 10000},
	}
	if err := collection.SaveUsageSamples(ctx, samples[:2]); err != nil {
		t.Fatal(err)
	}
	view := snapshotCollection(t, collection, nil, now)
	if view.RegularEarned != 1 || view.Stats.SpeedDay != nil || view.Stats.ClaimDayUnpriced != 1 ||
		view.Stats.ClaimDayCents != nil || view.DistinctClaims != 1 {
		t.Fatalf("unexpected stats before third sample: %+v", view)
	}
	if err := collection.SaveUsageSamples(ctx, samples); err != nil {
		t.Fatal(err)
	}
	view = snapshotCollection(t, collection, nil, now)
	if view.RegularEarned != 8 || len(view.Gyms) != 10 || view.Gyms[8].EarnedAt == "" ||
		view.Gyms[9].EarnedAt == "" || view.Stats.SpeedDay == nil || *view.Stats.SpeedDay != 60 ||
		view.Stats.TokensAll == nil || *view.Stats.TokensAll != 3000 || view.RocketRevealed {
		t.Fatalf("unexpected stats at threshold: %+v", view)
	}
	board, err := collection.Leaderboard(ctx, now)
	if err != nil {
		t.Fatal(err)
	}
	if board.Day != view.Day || board.Stats.SpeedDay == nil ||
		*board.Stats.SpeedDay != *view.Stats.SpeedDay || *board.Stats.TokensAll != 3000 ||
		len(board.History) != 1 || board.History[0].Day != board.Day ||
		board.History[0].Tokens != 3000 {
		t.Fatalf("leaderboard data: %+v", board)
	}
	for i := 0; i < 2; i++ {
		if err := collection.RevealRocket(ctx, now); err != nil {
			t.Fatal(err)
		}
	}
	for i := range samples {
		samples[i].OutputTokens, samples[i].GenerationMS = 0, 0
	}
	if err := collection.SaveUsageSamples(ctx, samples); err != nil {
		t.Fatal(err)
	}
	after := snapshotCollection(t, collection, nil, now.AddDate(0, 0, 1))
	if after.RegularEarned != 8 || !after.RocketRevealed || after.Stats.SpeedBest != nil ||
		after.Gyms[9].EarnedAt != view.Gyms[9].EarnedAt || after.Stats.ClaimDayUnpriced != 0 ||
		after.Stats.ClaimAllUnpriced != 1 {
		t.Fatalf("unexpected later snapshot: %+v", after)
	}
}

func TestLeaderboardReportsDailyPeakSpeedAndSeries(t *testing.T) {
	collection, _ := openCollection(t)
	ctx := context.Background()
	now := time.Date(2026, 12, 3, 4, 0, 0, 0, time.UTC)
	samples := []tokenspeed.UsageSample{
		{ID: "day1", Day: "2026-12-02", Tokens: 1000, OutputTokens: 100, GenerationMS: 5000},
		{ID: "day2-a", Day: "2026-12-03", Tokens: 1000, OutputTokens: 100, GenerationMS: 5000},
		{ID: "day2-b", Day: "2026-12-03", Tokens: 2000, OutputTokens: 300, GenerationMS: 5000},
		{ID: "day2-c", Day: "2026-12-03", Tokens: 3000, OutputTokens: 600, GenerationMS: 5000},
		{ID: "day2-outlier", Day: "2026-12-03", Tokens: 111346, OutputTokens: 8311, GenerationMS: 1445},
	}
	if err := collection.SaveUsageSamples(ctx, samples); err != nil {
		t.Fatal(err)
	}
	board, err := collection.Leaderboard(ctx, now)
	if err != nil {
		t.Fatal(err)
	}
	if board.Stats.SpeedPeakDay == nil || *board.Stats.SpeedPeakDay != 120 ||
		board.Stats.SpeedDay == nil || *board.Stats.SpeedDay != 120 ||
		board.Stats.SpeedBest == nil || *board.Stats.SpeedBest != 120 {
		t.Fatalf("daily peak speeds: %+v", board.Stats)
	}
	if len(board.History) != 2 || board.History[0].PeakSpeed != 0 ||
		board.History[1].PeakSpeed != 120 || board.History[1].Tokens != 117346 ||
		board.History[1].SpeedSamples != 3 {
		t.Fatalf("daily history: %+v", board.History)
	}
}

func TestGymThresholdsUseEitherClaimsOrTokens(t *testing.T) {
	for _, n := range []int{1, 3, 5, 8, 12, 16, 20, 24} {
		t.Run(fmt.Sprint(n), func(t *testing.T) {
			collection, _ := openCollection(t)
			now := time.Date(2026, 12, 3, 1, 0, 0, 0, time.UTC)
			source := Snapshot{}
			for i := 0; i < n; i++ {
				source.Deals = append(source.Deals, Deal{ID: fmt.Sprint(i), Kind: "once"})
			}
			for _, deal := range source.Deals {
				if err := collection.ConfirmExternalClaim(context.Background(), source, deal.ID, now); err != nil {
					t.Fatal(err)
				}
			}
			view := snapshotCollection(t, collection, nil, now)
			for _, gym := range view.Gyms[:8] {
				if (gym.EarnedAt != "") != (n >= gym.Claims) {
					t.Fatalf("wrong claim threshold at %d: %+v", n, gym)
				}
			}
		})
	}
	collection, _ := openCollection(t)
	now := time.Date(2026, 12, 3, 1, 0, 0, 0, time.UTC)
	if err := collection.SaveUsageSamples(context.Background(), []tokenspeed.UsageSample{
		{ID: "token-only", Day: "2026-12-03", Tokens: 1_000_000},
	}); err != nil {
		t.Fatal(err)
	}
	view := snapshotCollection(t, collection, nil, now)
	if view.RegularEarned != 3 || view.Gyms[2].Path != "tokens" || view.Gyms[2].Evidence != 1_000_000 {
		t.Fatalf("token path: %+v", view.Gyms)
	}
}
