package com.thesis.elearning.modules.course.controller;

import com.thesis.elearning.common.dto.ApiResponse;
import com.thesis.elearning.common.exception.AppException;
import com.thesis.elearning.common.exception.ErrorCode;
import java.io.IOException;
import java.net.MalformedURLException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Base64;
import org.springframework.core.env.Environment;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Streams uploaded learning materials for inline web preview.
 *
 * <p>{@code /materials/inline} returns base64-encoded bytes inside a standard
 * {@code application/json} {@link ApiResponse} so browser download managers
 * (such as IDM) that intercept {@code application/pdf} responses cannot hijack
 * pdf.js fetches with a 204/0-byte body.
 */
@RestController
public class MaterialStreamController {

    private final Path uploadRoot;

    public MaterialStreamController(final Environment environment) {
        final String configured = environment.getProperty("app.uploads.dir", "./uploads");
        this.uploadRoot = Paths.get(configured).toAbsolutePath().normalize();
    }

    @GetMapping("/materials/inline")
    public ApiResponse<InlineFilePayload> inline(@RequestParam("path") final String path)
            throws IOException {
        final Path target = resolveSafePath(path);
        if (target == null) {
            throw new AppException(ErrorCode.RESOURCE_NOT_FOUND, "Không tìm thấy tệp tài liệu.");
        }
        final String filename = target.getFileName().toString();
        final String contentType =
                filename.toLowerCase().endsWith(".pdf")
                        ? MediaType.APPLICATION_PDF_VALUE
                        : MediaType.APPLICATION_OCTET_STREAM_VALUE;
        final String base64 = Base64.getEncoder().encodeToString(Files.readAllBytes(target));
        return ApiResponse.success(
                new InlineFilePayload(filename, contentType, base64),
                "Tải dữ liệu xem trước tài liệu thành công");
    }

    @GetMapping("/materials/stream")
    public ResponseEntity<Resource> stream(@RequestParam("path") final String path)
            throws MalformedURLException {
        final Path target = resolveSafePath(path);
        if (target == null) {
            return ResponseEntity.notFound().build();
        }

        final Resource resource = new UrlResource(target.toUri());
        final String filename = target.getFileName().toString();
        final MediaType mediaType =
                filename.toLowerCase().endsWith(".pdf")
                        ? MediaType.APPLICATION_PDF
                        : MediaType.APPLICATION_OCTET_STREAM;

        return ResponseEntity.ok()
                .contentType(mediaType)
                .header(
                        HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.inline().filename(filename).build().toString())
                .header(HttpHeaders.CACHE_CONTROL, "public, max-age=3600")
                .body(resource);
    }

    private Path resolveSafePath(final String path) {
        if (path == null || path.isBlank()) {
            return null;
        }
        String relative = path.trim();
        if (relative.startsWith("/api/v1/")) {
            relative = relative.substring("/api/v1".length());
        }
        if (relative.startsWith("/uploads/")) {
            relative = relative.substring("/uploads/".length());
        } else if (relative.startsWith("uploads/")) {
            relative = relative.substring("uploads/".length());
        } else if (relative.startsWith("/")) {
            relative = relative.substring(1);
        }

        final Path target = uploadRoot.resolve(relative).normalize();
        if (!target.startsWith(uploadRoot) || !Files.isRegularFile(target)) {
            return null;
        }
        return target;
    }

    public record InlineFilePayload(String fileName, String contentType, String base64) {}
}
