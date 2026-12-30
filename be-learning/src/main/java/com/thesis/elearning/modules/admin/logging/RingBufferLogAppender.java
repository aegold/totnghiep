package com.thesis.elearning.modules.admin.logging;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.LoggerContext;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.ThrowableProxyUtil;
import ch.qos.logback.core.AppenderBase;
import jakarta.annotation.PostConstruct;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * In-memory Logback ring buffer capturing the latest 500 Backend log events
 * (INFO/WARN/ERROR + stacktraces) without modifying stdout logging.
 */
@Component
public class RingBufferLogAppender extends AppenderBase<ILoggingEvent> {

    private static final int MAX_ENTRIES = 500;
    private static final Deque<LogEntryDto> BUFFER = new ArrayDeque<>(MAX_ENTRIES);
    private static volatile boolean installed = false;

    @PostConstruct
    public void install() {
        if (installed) {
            return;
        }
        synchronized (RingBufferLogAppender.class) {
            if (installed) {
                return;
            }
            if (LoggerFactory.getILoggerFactory() instanceof LoggerContext context) {
                setName("ADMIN_RING_BUFFER");
                setContext(context);
                start();
                final Logger root = context.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
                root.addAppender(this);
                installed = true;
            }
        }
    }

    @Override
    protected void append(final ILoggingEvent event) {
        if (event == null || event.getLevel().levelInt < Level.INFO_INT) {
            return;
        }
        final String stack =
                event.getThrowableProxy() != null
                        ? ThrowableProxyUtil.asString(event.getThrowableProxy())
                        : null;
        final String level =
                event.getLevel().equals(Level.ERROR)
                        ? "ERROR"
                        : event.getLevel().equals(Level.WARN) ? "WARN" : "INFO";
        final LogEntryDto entry =
                new LogEntryDto(
                        Instant.ofEpochMilli(event.getTimeStamp()).toString(),
                        "BE",
                        level,
                        event.getLoggerName(),
                        event.getFormattedMessage(),
                        stack,
                        null,
                        null);
        synchronized (BUFFER) {
            if (BUFFER.size() >= MAX_ENTRIES) {
                BUFFER.removeFirst();
            }
            BUFFER.addLast(entry);
        }
    }

    public static List<LogEntryDto> query(
            final String level, final String search, final int limit) {
        final String lvl = level == null ? "ALL" : level.toUpperCase(Locale.ROOT);
        final String q = search == null ? "" : search.trim().toLowerCase(Locale.ROOT);
        final List<LogEntryDto> snapshot;
        synchronized (BUFFER) {
            snapshot = new ArrayList<>(BUFFER);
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

    public static Map<String, Integer> counts() {
        int err = 0;
        int warn = 0;
        int info = 0;
        synchronized (BUFFER) {
            for (final LogEntryDto e : BUFFER) {
                switch (e.level()) {
                    case "ERROR" -> err++;
                    case "WARN" -> warn++;
                    default -> info++;
                }
            }
            return Map.of("total", BUFFER.size(), "error", err, "warn", warn, "info", info);
        }
    }

    public static int clear() {
        synchronized (BUFFER) {
            final int n = BUFFER.size();
            BUFFER.clear();
            return n;
        }
    }

    private static boolean matches(final LogEntryDto e, final String q) {
        return (e.message() != null && e.message().toLowerCase(Locale.ROOT).contains(q))
                || (e.logger() != null && e.logger().toLowerCase(Locale.ROOT).contains(q))
                || (e.stackTrace() != null && e.stackTrace().toLowerCase(Locale.ROOT).contains(q));
    }
}
