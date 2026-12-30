package com.thesis.elearning.modules.admin.logging;

/** Unified log entry shared across FE, BE, and AI sources in the Admin Ops Console. */
public record LogEntryDto(
        String timestamp,
        String source,
        String level,
        String logger,
        String message,
        String stackTrace,
        String url,
        String username) {}
