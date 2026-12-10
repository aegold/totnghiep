package com.thesis.elearning.config.ratelimit;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.common.exception.ErrorCode;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Protects high-risk endpoints (e.g. {@code POST /auth/login}) against brute-force and traffic
 * spikes with HTTP 429 and a {@code Retry-After} header.
 */
@Component
public class RateLimitFilter extends OncePerRequestFilter {

    private final RateLimiter rateLimiter;
    private final ObjectMapper objectMapper;
    private final boolean enabled;
    private final int loginLimitPerMinute;

    public RateLimitFilter(
            final RateLimiter rateLimiter,
            final ObjectMapper objectMapper,
            @Value("${app.rate-limit.enabled:true}") final boolean enabled,
            @Value("${app.rate-limit.login-per-minute:20}") final int loginLimitPerMinute) {
        this.rateLimiter = rateLimiter;
        this.objectMapper = objectMapper;
        this.enabled = enabled;
        this.loginLimitPerMinute = loginLimitPerMinute;
    }

    @Override
    protected void doFilterInternal(
            final HttpServletRequest request,
            final HttpServletResponse response,
            final FilterChain filterChain)
            throws ServletException, IOException {

        if (!enabled || !isLoginAttempt(request)) {
            filterChain.doFilter(request, response);
            return;
        }

        final String clientIp = resolveClientIp(request);
        final RateLimiter.Decision decision =
                rateLimiter.allow("login:" + clientIp, loginLimitPerMinute, Duration.ofMinutes(1));

        response.setHeader("X-RateLimit-Limit", String.valueOf(loginLimitPerMinute));
        response.setHeader("X-RateLimit-Remaining", String.valueOf(decision.remaining()));

        if (!decision.allowed()) {
            response.setStatus(ErrorCode.RATE_LIMIT_EXCEEDED.statusValue());
            response.setHeader("Retry-After", String.valueOf(decision.retryAfterSeconds()));
            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            objectMapper.writeValue(
                    response.getWriter(),
                    ApiResponse.error(
                            ErrorCode.RATE_LIMIT_EXCEEDED.defaultMessage(),
                            ErrorCode.RATE_LIMIT_EXCEEDED.code()));
            return;
        }

        filterChain.doFilter(request, response);
    }

    private static boolean isLoginAttempt(final HttpServletRequest request) {
        if (!"POST".equalsIgnoreCase(request.getMethod())) {
            return false;
        }
        final String path = request.getServletPath();
        final String uri = request.getRequestURI();
        return "/auth/login".equals(path)
                || "/auth/login".equals(uri)
                || "/api/v1/auth/login".equals(uri);
    }

    private static String resolveClientIp(final HttpServletRequest request) {
        final String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            return forwarded.split(",")[0].trim();
        }
        return request.getRemoteAddr() != null ? request.getRemoteAddr() : "unknown";
    }
}
