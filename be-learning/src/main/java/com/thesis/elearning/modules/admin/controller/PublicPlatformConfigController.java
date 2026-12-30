package com.thesis.elearning.modules.admin.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.modules.admin.controller.AdminSettingsController.PlatformSettings;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Public read-only platform configuration (banner, name, registration toggle). */
@RestController
@RequestMapping("/public")
public class PublicPlatformConfigController {

    private static final Path PLATFORM_SETTINGS_PATH =
            Files.exists(Path.of("/data"))
                    ? Path.of("/data/platform_settings.json")
                    : Path.of("data/platform_settings.json");

    private final ObjectMapper objectMapper;

    public PublicPlatformConfigController(final ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @GetMapping("/platform-config")
    public ApiResponse<PlatformSettings> getPublicConfig() {
        return ApiResponse.success(load(objectMapper), "Lấy cấu hình nền tảng thành công.");
    }

    public static PlatformSettings load(final ObjectMapper mapper) {
        if (!Files.exists(PLATFORM_SETTINGS_PATH)) {
            return PlatformSettings.defaults();
        }
        try {
            return mapper.readValue(PLATFORM_SETTINGS_PATH.toFile(), PlatformSettings.class);
        } catch (final IOException ex) {
            return PlatformSettings.defaults();
        }
    }
}
