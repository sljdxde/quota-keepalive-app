package tokenspeed

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"time"

	"qka/internal/applog"
)

// UsageSample contains a completed response's measurements without transcript metadata.
type UsageSample struct {
	ID           string
	Day          string
	Tokens       int64
	OutputTokens int64
	GenerationMS int64
}

func usageSample(record responseRecord) UsageSample {
	if !record.final || record.key == "" || record.endMS <= 0 || record.usage.total <= 0 {
		return UsageSample{}
	}
	sample := UsageSample{
		Day:    beijingDay(time.UnixMilli(record.endMS)),
		Tokens: record.usage.total,
	}
	// The live gauge allows a wall-clock fallback. The leaderboard requires
	// actual generation timing and excludes sources marked as estimates.
	if !record.noMeasuredRate && record.hasStart && record.startMS > 0 &&
		record.startMS < record.endMS && record.endMS-record.startMS <= maxResponseAge.Milliseconds() {
		sample.OutputTokens, sample.GenerationMS = decodedResponse(record)
		if sample.GenerationMS <= 0 {
			sample.OutputTokens = 0
		}
	}
	return sample
}

// queueUsageSample runs under the scan lock.
func (s *Service) queueUsageSample(record, previous responseRecord) {
	sample := usageSample(record)
	if sample.Tokens == 0 || sample == usageSample(previous) {
		return
	}
	sum := sha256.Sum256([]byte(record.source + "\x00" + record.key))
	sample.ID = hex.EncodeToString(sum[:])
	if s.usageQueue == nil {
		s.usageQueue = make(map[string]UsageSample)
	}
	s.usageQueue[sample.ID] = sample
}

func (s *Service) flushUsageSamples(ctx context.Context) {
	if s.cfg.SaveUsageSamples == nil || ctx.Err() != nil {
		return
	}
	s.usageMu.Lock()
	defer s.usageMu.Unlock()
	if time.Now().Before(s.usageRetry) {
		return
	}
	s.mu.Lock()
	pending := s.usageQueue
	s.usageQueue = nil
	s.mu.Unlock()
	if len(pending) == 0 {
		return
	}
	samples := make([]UsageSample, 0, len(pending))
	for _, sample := range pending {
		samples = append(samples, sample)
	}
	if err := s.cfg.SaveUsageSamples(ctx, samples); err != nil {
		s.mu.Lock()
		for id, sample := range s.usageQueue {
			pending[id] = sample
		}
		s.usageQueue = pending
		s.mu.Unlock()
		s.usageRetry = time.Now().Add(30 * time.Second)
		applog.Warnf("tokenspeed", "本地额度统计保存失败，将重试：%v", err)
	}
}
