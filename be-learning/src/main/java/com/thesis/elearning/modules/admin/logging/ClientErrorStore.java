package com.thesis.elearning.modules.admin.logging;

import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Thread-safe in-memory buffer retaining the latest 300 Frontend client error reports. */
@Component
public class ClientErrorStore {

    private static final int MAX_ENTRIES = 300;
    private final Deque<LogEntryDto> buffer = new ArrayDeque<>(MAX_ENTRIES);

    public void add(
            final String level,
            final String sourceTag,
            final String message,
            final String stackTrace,
            final String url,
            final String username) {
        final String normLevel =
                level == null ? "ERROR" : level.trim().toUpperCase(Locale.ROOT);
        final String safeMsg = truncate(message == null ? "Unknown client error" : message, 1000);
        final String safeStack = stackTrace == null ? null : truncate(stackTrace, 4000);
        final LogEntryDto entry =
                new LogEntryDto(
                        Instant.now().toString(),
                        "FE",
                        List.of("ERROR", "WARN", "INFO").contains(normLevel) ? normLevel : "ERROR",
                        sourceTag == null || sourceTag.isBlank() ? "browser" : truncate(sourceTag, 120),
                        safeMsg,
                        safeStack,
                        url == null ? null : truncate(url, 300),
                        username);
        synchronized (buffer) {
            if (buffer.size() >= MAX_ENTRIES) {
                buffer.removeFirst();
            }
            buffer.addLast(entry);
        }
    }

    public List<LogEntryDto> query(final String level, final String search, final int limit) {
        final String lvl = level == null ? "ALL" : level.toUpperCase(Locale.ROOT);
        final String q = search == null ? "" : search.trim().toLowerCase(Locale.ROOT);
        final List<LogEntryDto> snapshot;
        synchronized (buffer) {
            snapshot = new ArrayList<>(buffer);
        }
        final List<LogEntryDto> out = new ArrayList<>();
        for (int i = snapshot.size() - 1; i >= 0 && out.size() < limit; i--) {
            final LogEntryDto e = snapshot.get(i);
            if (!"ALL".equals(lvl) && !lvl.equals(e.level())) {
                continue;
            }
            if (!q.isEmpty() && !matches(e, q)) {
                continue;
            }
            out.add(e);
        }
        return out;
    }

    public Map<String, Integer> counts() {
        int err = 0;
        int warn = 0;
        int info = 0;
        synchronized (buffer) {
            for (final LogEntryDto e : buffer) {
                switch (e.level()) {
                    case "ERROR" -> err++;
                    case "WARN" -> warn++;
                    default -> info++;
                }
            }
            return Map.of("total", buffer.size(), "error", err, "warn", warn, "info", info);
        }
    }

    public int clear() {
        synchronized (buffer) {
            final int n = buffer.size();
            buffer.clear();
            return n;
        }
    }

    private static boolean matches(final LogEntryDto e, final String q) {
        return (e.message() != null && e.message().toLowerCase(Locale.ROOT).contains(q))
                || (e.logger() != null && e.logger().toLowerCase(Locale.ROOT).contains(q))
                || (e.url() != null && e.url().toLowerCase(Locale.ROOT).contains(q))
                || (e.stackTrace() != null && e.stackTrace().toLowerCase(Locale.ROOT).contains(q));
    }

    private static String truncate(final String s, final int max) {
        return s.length() <= max ? s : s.substring(0, max) + "…";
    }
}
