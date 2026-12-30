package com.thesis.elearning.modules.admin.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.modules.admin.logging.ClientErrorStore;
import com.thesis.elearning.modules.admin.logging.LogEntryDto;
import com.thesis.elearning.modules.admin.logging.RingBufferLogAppender;
import java.io.File;
import java.lang.management.ManagementFactory;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Infrastructure, AI/LLM status, academic inventory, and unified FE/BE/AI log console
 * endpoints for administrators.
 */
@RestController
@RequestMapping("/admin/system")
@PreAuthorize("hasRole('ADMIN')")
public class AdminSystemController {

    private final JdbcTemplate jdbc;
    private final ClientErrorStore clientErrorStore;
    private final ObjectMapper objectMapper;
    private final String aiBaseUrl;
    private final String redisHost;
    private final int redisPort;
    private final HttpClient httpClient;

    public AdminSystemController(
            final JdbcTemplate jdbc,
            final ClientErrorStore clientErrorStore,
            final ObjectMapper objectMapper,
            @Value("${app.ai.base-url:http://127.0.0.1:8000}") final String aiBaseUrl,
            @Value("${spring.data.redis.host:127.0.0.1}") final String redisHost,
            @Value("${spring.data.redis.port:6379}") final int redisPort) {
        this.jdbc = jdbc;
        this.clientErrorStore = clientErrorStore;
        this.objectMapper = objectMapper;
        this.aiBaseUrl = aiBaseUrl.replaceAll("/+$", "");
        this.redisHost = redisHost;
        this.redisPort = redisPort;
        this.httpClient =
                HttpClient.newBuilder()
                        .version(HttpClient.Version.HTTP_1_1)
                        .connectTimeout(Duration.ofSeconds(3))
                        .build();
    }

    @GetMapping("/overview")
    public ApiResponse<Map<String, Object>> overview(
            @RequestParam(defaultValue = "false") final boolean probe) {
        final Map<String, Object> result = new LinkedHashMap<>();
        result.put("jvm", collectJvmAndHost());
        result.put("database", collectDatabaseHealth());
        result.put("redis", collectRedisHealth());
        final JsonNode aiStatus = fetchAiStatus(probe);
        result.put("aiService", aiStatus);
        result.put("inventory", collectInventory());

        final Map<String, Object> logCounts = new LinkedHashMap<>();
        logCounts.put("BE", RingBufferLogAppender.counts());
        logCounts.put("FE", clientErrorStore.counts());
        if (aiStatus != null && aiStatus.has("logCounts")) {
            logCounts.put("AI", aiStatus.get("logCounts"));
        } else {
            logCounts.put("AI", Map.of("total", 0, "error", 0, "warn", 0, "info", 0));
        }
        result.put("logCounts", logCounts);
        return ApiResponse.success(result, "Lấy thông tin hạ tầng thành công.");
    }

    @GetMapping("/logs")
    public ApiResponse<Map<String, Object>> logs(
            @RequestParam(defaultValue = "ALL") final String source,
            @RequestParam(defaultValue = "ALL") final String level,
            @RequestParam(defaultValue = "") final String q,
            @RequestParam(defaultValue = "150") final int limit) {
        final String src = source.toUpperCase(Locale.ROOT);
        final int bounded = Math.max(1, Math.min(limit, 500));
        final List<LogEntryDto> merged = new ArrayList<>();

        if ("ALL".equals(src) || "BE".equals(src)) {
            merged.addAll(RingBufferLogAppender.query(level, q, bounded));
        }
        if ("ALL".equals(src) || "FE".equals(src)) {
            merged.addAll(clientErrorStore.query(level, q, bounded));
        }
        if ("ALL".equals(src) || "AI".equals(src)) {
            merged.addAll(fetchAiLogs(level, q, bounded));
        }

        merged.sort(
                Comparator.comparing(
                                (LogEntryDto e) -> e.timestamp() == null ? "" : e.timestamp())
                        .reversed());
        final List<LogEntryDto> trimmed =
                merged.size() > bounded ? merged.subList(0, bounded) : merged;

        final Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("BE", RingBufferLogAppender.counts());
        counts.put("FE", clientErrorStore.counts());
        final JsonNode aiStatus = fetchAiStatus(false);
        counts.put(
                "AI",
                aiStatus != null && aiStatus.has("logCounts")
                        ? aiStatus.get("logCounts")
                        : Map.of("total", 0, "error", 0, "warn", 0, "info", 0));

        return ApiResponse.success(
                Map.of("logs", trimmed, "counts", counts), "Lấy nhật ký hệ thống thành công.");
    }

    @DeleteMapping("/logs")
    public ApiResponse<Map<String, Integer>> clearLogs(
            @RequestParam(defaultValue = "ALL") final String source) {
        final String src = source.toUpperCase(Locale.ROOT);
        final Map<String, Integer> cleared = new LinkedHashMap<>();
        if ("ALL".equals(src) || "BE".equals(src)) {
            cleared.put("BE", RingBufferLogAppender.clear());
        }
        if ("ALL".equals(src) || "FE".equals(src)) {
            cleared.put("FE", clientErrorStore.clear());
        }
        if ("ALL".equals(src) || "AI".equals(src)) {
            cleared.put("AI", clearAiLogs());
        }
        return ApiResponse.success(cleared, "Đã xóa bộ đệm log.");
    }

    /* ------------------------------------------------------------------ */
    /*  Infrastructure Collectors                                          */
    /* ------------------------------------------------------------------ */

    private Map<String, Object> collectJvmAndHost() {
        final Runtime rt = Runtime.getRuntime();
        final long maxMb = rt.maxMemory() / (1024 * 1024);
        final long totalMb = rt.totalMemory() / (1024 * 1024);
        final long freeMb = rt.freeMemory() / (1024 * 1024);
        final long usedMb = totalMb - freeMb;
        final double usedPct = maxMb > 0 ? Math.round((usedMb * 1000.0) / maxMb) / 10.0 : 0.0;

        final long uptimeSec = ManagementFactory.getRuntimeMXBean().getUptime() / 1000;
        final double loadAvg = ManagementFactory.getOperatingSystemMXBean().getSystemLoadAverage();

        final File rootDisk = new File("/data").exists() ? new File("/data") : new File("/");
        final long diskTotalGb = rootDisk.getTotalSpace() / (1024L * 1024 * 1024);
        final long diskFreeGb = rootDisk.getFreeSpace() / (1024L * 1024 * 1024);
        final long diskUsedGb = Math.max(0, diskTotalGb - diskFreeGb);

        final Map<String, Object> map = new LinkedHashMap<>();
        map.put("status", "UP");
        map.put("javaVersion", System.getProperty("java.version"));
        map.put("osName", System.getProperty("os.name") + " " + System.getProperty("os.arch"));
        map.put("cpuCores", rt.availableProcessors());
        map.put("systemLoad", loadAvg >= 0 ? Math.round(loadAvg * 100.0) / 100.0 : null);
        map.put("uptimeSeconds", uptimeSec);
        map.put("heapUsedMb", usedMb);
        map.put("heapMaxMb", maxMb);
        map.put("heapUsedPct", usedPct);
        map.put("diskPath", rootDisk.getAbsolutePath());
        map.put("diskUsedGb", diskUsedGb);
        map.put("diskTotalGb", diskTotalGb);
        return map;
    }

    private Map<String, Object> collectDatabaseHealth() {
        final Map<String, Object> map = new LinkedHashMap<>();
        final long t0 = System.nanoTime();
        try {
            jdbc.queryForObject("SELECT 1", Integer.class);
            final long latencyMs = (System.nanoTime() - t0) / 1_000_000;
            final String version =
                    jdbc.queryForObject("SELECT VERSION()", String.class);
            final Double sizeMb =
                    jdbc.queryForObject(
                            "SELECT ROUND(SUM(data_length + index_length) / 1024 / 1024, 2) "
                                    + "FROM information_schema.tables WHERE table_schema = DATABASE()",
                            Double.class);
            final Integer tables =
                    jdbc.queryForObject(
                            "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()",
                            Integer.class);
            final Integer connections =
                    jdbc.queryForObject(
                            "SELECT COUNT(*) FROM information_schema.processlist", Integer.class);
            map.put("status", "UP");
            map.put("latencyMs", latencyMs);
            map.put("version", version);
            map.put("sizeMb", sizeMb != null ? sizeMb : 0.0);
            map.put("tableCount", tables != null ? tables : 0);
            map.put("activeConnections", connections != null ? connections : 1);
        } catch (final Exception ex) {
            map.put("status", "DOWN");
            map.put("error", ex.getMessage());
        }
        return map;
    }

    private Map<String, Object> collectRedisHealth() {
        final Map<String, Object> map = new LinkedHashMap<>();
        map.put("endpoint", redisHost + ":" + redisPort);
        final long t0 = System.nanoTime();
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(redisHost, redisPort), 1000);
            final long latencyMs = (System.nanoTime() - t0) / 1_000_000;
            map.put("status", "UP");
            map.put("latencyMs", latencyMs);
        } catch (final Exception ex) {
            map.put("status", "DOWN");
            map.put("error", ex.getMessage());
        }
        return map;
    }

    /* ------------------------------------------------------------------ */
    /*  AI Service Proxy                                                   */
    /* ------------------------------------------------------------------ */

    private JsonNode fetchAiStatus(final boolean probe) {
        try {
            final HttpRequest req =
                    HttpRequest.newBuilder(
                                    URI.create(aiBaseUrl + "/api/v1/ai/admin/status?probe=" + probe))
                            .timeout(Duration.ofSeconds(probe ? 12 : 4))
                            .GET()
                            .build();
            final HttpResponse<String> resp =
                    httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() == 200) {
                return objectMapper.readTree(resp.body());
            }
        } catch (final Exception ignored) {
            // Handled below by returning a DOWN payload
        }
        return objectMapper
                .createObjectNode()
                .put("status", "DOWN")
                .put("service", "ai-tutor")
                .put("error", "Không kết nối được tới AI Service (" + aiBaseUrl + ").");
    }

    private List<LogEntryDto> fetchAiLogs(
            final String level, final String q, final int limit) {
        try {
            final String encQ = URLEncoder.encode(q == null ? "" : q, StandardCharsets.UTF_8);
            final String url =
                    aiBaseUrl
                            + "/api/v1/ai/admin/logs?level="
                            + level
                            + "&q="
                            + encQ
                            + "&limit="
                            + limit;
            final HttpRequest req =
                    HttpRequest.newBuilder(URI.create(url))
                            .timeout(Duration.ofSeconds(4))
                            .GET()
                            .build();
            final HttpResponse<String> resp =
                    httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() != 200) {
                return List.of();
            }
            final JsonNode root = objectMapper.readTree(resp.body());
            final List<LogEntryDto> list = new ArrayList<>();
            for (final JsonNode n : root.path("logs")) {
                list.add(
                        new LogEntryDto(
                                n.path("timestamp").asText(""),
                                "AI",
                                n.path("level").asText("INFO"),
                                n.path("logger").asText("ai-learning"),
                                n.path("message").asText(""),
                                n.hasNonNull("stackTrace") ? n.get("stackTrace").asText() : null,
                                null,
                                null));
            }
            return list;
        } catch (final Exception ignored) {
            return List.of();
        }
    }

    private int clearAiLogs() {
        try {
            final HttpRequest req =
                    HttpRequest.newBuilder(URI.create(aiBaseUrl + "/api/v1/ai/admin/logs"))
                            .timeout(Duration.ofSeconds(4))
                            .DELETE()
                            .build();
            final HttpResponse<String> resp =
                    httpClient.send(req, HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() == 200) {
                return objectMapper.readTree(resp.body()).path("cleared").asInt(0);
            }
        } catch (final Exception ignored) {
            // Return 0 if unreachable
        }
        return 0;
    }

    /* ------------------------------------------------------------------ */
    /*  Academic Inventory                                                 */
    /* ------------------------------------------------------------------ */

    private Map<String, Object> collectInventory() {
        final Map<String, Object> inv = new LinkedHashMap<>();

        // Users by role
        final List<Map<String, Object>> roles =
                jdbc.queryForList(
                        "SELECT r.role_code AS roleCode, COUNT(DISTINCT u.user_id) AS count "
                                + "FROM roles r "
                                + "LEFT JOIN user_roles ur ON ur.role_id = r.role_id "
                                + "LEFT JOIN users u ON u.user_id = ur.user_id AND u.is_deleted = 0 "
                                + "GROUP BY r.role_code ORDER BY r.role_code");
        inv.put("usersByRole", roles);
        inv.put("totalUsers", count("SELECT COUNT(*) FROM users WHERE is_deleted = 0"));

        // Totals
        inv.put("totalSubjects", count("SELECT COUNT(*) FROM subjects"));
        inv.put("totalCourses", count("SELECT COUNT(*) FROM courses WHERE is_deleted = 0"));
        inv.put("totalChapters", count("SELECT COUNT(*) FROM chapters WHERE is_deleted = 0"));
        inv.put("totalLessons", count("SELECT COUNT(*) FROM lessons WHERE is_deleted = 0"));
        inv.put("totalMaterials", count("SELECT COUNT(*) FROM materials"));
        inv.put("indexedMaterials", count("SELECT COUNT(*) FROM materials WHERE is_indexed_for_ai = 1"));
        inv.put("totalNodes", count("SELECT COUNT(*) FROM knowledge_nodes"));
        inv.put("totalExams", count("SELECT COUNT(*) FROM exams WHERE is_deleted = 0"));
        inv.put("totalQuestions", count("SELECT COUNT(*) FROM questions WHERE is_deleted = 0"));
        inv.put("totalSubmissions", count("SELECT COUNT(*) FROM exam_submissions WHERE submitted_at IS NOT NULL"));
        inv.put("totalAnswers", count("SELECT COUNT(*) FROM submission_answers"));

        // Question types breakdown
        final List<Map<String, Object>> qTypes =
                jdbc.queryForList(
                        "SELECT question_type AS type, COUNT(*) AS count "
                                + "FROM questions WHERE is_deleted = 0 "
                                + "GROUP BY question_type ORDER BY count DESC");
        inv.put("questionsByType", qTypes);

        // Per-subject breakdown
        final List<Map<String, Object>> bySubject =
                jdbc.queryForList(
                        "SELECT s.subject_code AS code, s.subject_name AS name, "
                                + "COUNT(DISTINCT kn.node_id) AS nodes, "
                                + "(SELECT COUNT(*) FROM chapters ch JOIN courses c2 ON c2.course_id = ch.course_id WHERE c2.subject_id = s.subject_id AND ch.is_deleted = 0 AND c2.is_deleted = 0) AS chapters, "
                                + "(SELECT COUNT(*) FROM lessons l JOIN chapters ch ON ch.chapter_id = l.chapter_id JOIN courses c2 ON c2.course_id = ch.course_id WHERE c2.subject_id = s.subject_id AND l.is_deleted = 0 AND ch.is_deleted = 0 AND c2.is_deleted = 0) AS lessons, "
                                + "(SELECT COUNT(*) FROM materials m JOIN lessons l ON l.lesson_id = m.lesson_id JOIN chapters ch ON ch.chapter_id = l.chapter_id JOIN courses c2 ON c2.course_id = ch.course_id WHERE c2.subject_id = s.subject_id AND l.is_deleted = 0 AND c2.is_deleted = 0) AS materials, "
                                + "(SELECT COUNT(*) FROM exams e JOIN courses c2 ON c2.course_id = e.course_id WHERE c2.subject_id = s.subject_id AND e.is_deleted = 0 AND c2.is_deleted = 0) AS exams, "
                                + "(SELECT COUNT(*) FROM questions q JOIN knowledge_nodes kn2 ON kn2.node_id = q.node_id WHERE kn2.subject_id = s.subject_id AND q.is_deleted = 0) AS questions, "
                                + "(SELECT COUNT(*) FROM exam_submissions es JOIN exams e ON e.exam_id = es.exam_id JOIN courses c2 ON c2.course_id = e.course_id WHERE c2.subject_id = s.subject_id AND es.submitted_at IS NOT NULL) AS submissions "
                                + "FROM subjects s "
                                + "LEFT JOIN knowledge_nodes kn ON kn.subject_id = s.subject_id "
                                + "GROUP BY s.subject_id, s.subject_code, s.subject_name "
                                + "ORDER BY s.subject_id");
        inv.put("bySubject", bySubject);

        return inv;
    }

    private long count(final String sql) {
        final Long n = jdbc.queryForObject(sql, Long.class);
        return n != null ? n : 0L;
    }
}
