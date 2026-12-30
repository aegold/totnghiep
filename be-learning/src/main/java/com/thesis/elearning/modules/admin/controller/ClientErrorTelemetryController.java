package com.thesis.elearning.modules.admin.controller;

import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.modules.admin.logging.ClientErrorStore;
import java.util.Map;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Accepts runtime error telemetry from authenticated browser sessions so admins
 * can diagnose Frontend issues alongside Backend and AI logs.
 */
@RestController
@RequestMapping("/telemetry")
public class ClientErrorTelemetryController {

    private final ClientErrorStore store;

    public ClientErrorTelemetryController(final ClientErrorStore store) {
        this.store = store;
    }

    public record ClientErrorRequest(
            String level, String source, String message, String stackTrace, String url) {}

    @PostMapping("/client-errors")
    public ApiResponse<Map<String, Boolean>> report(
            @RequestBody final ClientErrorRequest req, final Authentication authentication) {
        final String actor = authentication != null ? authentication.getName() : "anonymous";
        store.add(req.level(), req.source(), req.message(), req.stackTrace(), req.url(), actor);
        return ApiResponse.success(Map.of("accepted", true), "Đã ghi nhận log lỗi.");
    }
}
