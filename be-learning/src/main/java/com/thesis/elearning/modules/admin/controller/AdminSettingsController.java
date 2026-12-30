package com.thesis.elearning.modules.admin.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.thesis.elearning.common.dto.ApiResponse;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Persistent platform & hot-reload AI/LLM/OCR settings plus maintenance actions
 * for administrators.
 */
@RestController
@RequestMapping("/admin/settings")
@PreAuthorize("hasRole('ADMIN')")
public class AdminSettingsController {

    private static final Path PLATFORM_SETTINGS_PATH =
            Files.exists(Path.of("/data"))
                    ? Path.of("/data/platform_settings.json")
                    : Path.of("data/platform_settings.json");

    private final ObjectMapper objectMapper;
    private final CacheManager cacheManager;
    private final String aiBaseUrl;
    private final HttpClient httpClient;

    public AdminSettingsController(
            final ObjectMapper objectMapper,
            final CacheManager cacheManager,
            @Value("${app.ai.base-url:http://127.0.0.1:8000}") final String aiBaseUrl) {
        this.objectMapper = objectMapper;
        this.cacheManager = cacheManager;
        this.aiBaseUrl = aiBaseUrl.replaceAll("/+$", "");
        this.httpClient =
                HttpClient.newBuilder()
                        .version(HttpClient.Version.HTTP_1_1)
                        .connectTimeout(Duration.ofSeconds(3))
                        .build();
    }

    public record PlatformSettings(
            String platformName,
            String maintenanceNotice,
            boolean allowSelfRegistration,
            int defaultExamMaxAttempts,
            int tabSwitchWarningThreshold) {

        static PlatformSettings defaults() {
            return new PlatformSettings(
                    "Adaptive LMS — Ôn thi THPT Quốc gia",
                    "",
                    true,
                    5,
                    3);
        }
    }

    @GetMapping
    public ApiResponse<Map<String, Object>> getAll() {
        final Map<String, Object> result = new LinkedHashMap<>();
        result.put("platform", loadPlatformSettings());
        result.put("ai", proxyAi("GET", "/api/v1/ai/admin/config", null));
        result.put("platformSettingsPath", PLATFORM_SETTINGS_PATH.toString());
        return ApiResponse.success(result, "Lấy cài đặt hệ thống thành công.");
    }

    @PutMapping("/platform")
    public ApiResponse<PlatformSettings> savePlatform(@RequestBody final PlatformSettings req) {
        final PlatformSettings clean =
                new PlatformSettings(
                        req.platformName() == null || req.platformName().isBlank()
                                ? PlatformSettings.defaults().platformName()
                                : req.platformName().trim(),
                        req.maintenanceNotice() == null ? "" : req.maintenanceNotice().trim(),
                        req.allowSelfRegistration(),
                        Math.max(1, Math.min(req.defaultExamMaxAttempts(), 50)),
                        Math.max(1, Math.min(req.tabSwitchWarningThreshold(), 20)));
        try {
            if (PLATFORM_SETTINGS_PATH.getParent() != null) {
                Files.createDirectories(PLATFORM_SETTINGS_PATH.getParent());
            }
            Files.writeString(
                    PLATFORM_SETTINGS_PATH,
                    objectMapper.writerWithDefaultPrettyPrinter().writeValueAsString(clean));
        } catch (final IOException ex) {
            throw new RuntimeException("Không thể lưu file cấu hình nền tảng: " + ex.getMessage(), ex);
        }
        return ApiResponse.success(clean, "Đã lưu cài đặt nền tảng.");
    }

    @PutMapping("/ai")
    public ApiResponse<JsonNode> saveAi(@RequestBody final Map<String, Object> payload) {
        final JsonNode updated = proxyAi("PUT", "/api/v1/ai/admin/config", payload);
        return ApiResponse.success(updated, "Đã lưu và áp dụng cấu hình AI / LLM.");
    }

    @PostMapping("/actions/{action}")
    public ApiResponse<Object> runAction(@PathVariable final String action) {
        return switch (action) {
            case "clear-be-cache" -> {
                int count = 0;
                for (final String name : cacheManager.getCacheNames()) {
                    final Cache c = cacheManager.getCache(name);
                    if (c != null) {
                        c.clear();
                        count++;
                    }
                }
                yield ApiResponse.success(
                        Map.of("clearedCaches", count),
                        "Đã xóa " + count + " vùng cache Backend.");
            }
            case "clear-ai-cache" ->
                    ApiResponse.success(
                            proxyAi("POST", "/api/v1/ai/admin/actions/clear-cache", Map.of()),
                            "Đã xóa AI cache và reset circuit breakers.");
            case "reindex-rag" ->
                    ApiResponse.success(
                            proxyAi("POST", "/api/v1/ai/admin/actions/reindex-rag", Map.of()),
                            "Đã lập lại chỉ mục ChromaDB RAG.");
            default -> ApiResponse.success(Map.of("ignored", true), "Tác vụ không được hỗ trợ.");
        };
    }

    private PlatformSettings loadPlatformSettings() {
        if (!Files.exists(PLATFORM_SETTINGS_PATH)) {
            return PlatformSettings.defaults();
        }
        try {
            return objectMapper.readValue(PLATFORM_SETTINGS_PATH.toFile(), PlatformSettings.class);
        } catch (final IOException ex) {
            return PlatformSettings.defaults();
        }
    }

    private JsonNode proxyAi(
            final String method, final String path, final Object body) {
        try {
            final HttpRequest.Builder builder =
                    HttpRequest.newBuilder(URI.create(aiBaseUrl + path))
                            .timeout(Duration.ofSeconds(15))
                            .header("Content-Type", "application/json");
            if ("PUT".equals(method) || "POST".equals(method)) {
                final String json = objectMapper.writeValueAsString(body != null ? body : Map.of());
                builder.method(method, HttpRequest.BodyPublishers.ofString(json));
            } else {
                builder.GET();
            }
            final HttpResponse<String> resp =
                    httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                return objectMapper.readTree(resp.body());
            }
            return objectMapper
                    .createObjectNode()
                    .put("error", "AI Service trả về HTTP " + resp.statusCode());
        } catch (final Exception ex) {
            return objectMapper
                    .createObjectNode()
                    .put("error", "Không kết nối được AI Service: " + ex.getMessage());
        }
    }
}
