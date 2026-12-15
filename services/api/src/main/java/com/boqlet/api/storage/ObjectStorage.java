package com.boqlet.api.storage;

import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.CompleteModelUploadRequestPartsInner;
import com.boqlet.contract.model.UploadInstructions;
import com.boqlet.contract.model.UploadInstructionsPartsInner;
import com.boqlet.contract.model.UploadInstructionsUploadedPartsInner;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.*;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

@Service
public class ObjectStorage {
    private static final Duration UPLOAD_TTL = Duration.ofHours(1);
    private static final Duration DOWNLOAD_TTL = Duration.ofMinutes(5);
    private static final long MULTIPART_THRESHOLD = 100L << 20;
    private static final int PART_SIZE = 16 << 20;

    private final String bucket;
    private final S3Client client;
    private final S3Presigner presigner;
    /** Signs the URLs engine workers use (review D-50), for the address they reach storage at. */
    private final S3Presigner workerPresigner;

    public ObjectStorage(@Value("${boqlet.storage.bucket:}") String bucket,
                         @Value("${boqlet.storage.region}") String region,
                         @Value("${boqlet.storage.endpoint:}") String endpoint,
                         @Value("${boqlet.storage.public-endpoint:}") String publicEndpoint,
                         @Value("${boqlet.storage.worker-endpoint:}") String workerEndpoint) {
        this.bucket = bucket;
        if (bucket.isBlank()) {
            client = null;
            presigner = null;
            workerPresigner = null;
            return;
        }
        var clientBuilder = S3Client.builder().region(Region.of(region));
        if (!endpoint.isBlank()) clientBuilder.endpointOverride(URI.create(endpoint)).forcePathStyle(true);
        String signingEndpoint = publicEndpoint.isBlank() ? endpoint : publicEndpoint;
        String workerSigningEndpoint = workerEndpoint.isBlank() ? endpoint : workerEndpoint;
        client = clientBuilder.build();
        presigner = presigner(region, signingEndpoint);
        workerPresigner = workerSigningEndpoint.equals(signingEndpoint) ? presigner : presigner(region, workerSigningEndpoint);
    }

    private static S3Presigner presigner(String region, String endpoint) {
        var builder = S3Presigner.builder().region(Region.of(region));
        if (!endpoint.isBlank()) builder.endpointOverride(URI.create(endpoint))
                .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).build());
        return builder.build();
    }

    /** Whether a bucket is configured (a test or a local run without storage has none). */
    public boolean available() {
        return client != null;
    }

    /**
     * A URL an engine worker uses to read ({@code GET}) or write ({@code PUT}) one object for {@code ttl} (review
     * D-50): signed for the storage address the workers reach ({@code boqlet.storage.worker-endpoint}, else the
     * API's own {@code endpoint}), not the browsers' public one. Workers hold no storage credentials.
     */
    public String workerUrl(String method, String key, Duration ttl) {
        configured();
        return switch (method) {
            case "GET" -> workerPresigner.presignGetObject(request -> request.signatureDuration(ttl)
                    .getObjectRequest(object -> object.bucket(bucket).key(key))).url().toString();
            case "PUT" -> workerPresigner.presignPutObject(request -> request.signatureDuration(ttl)
                    .putObjectRequest(object -> object.bucket(bucket).key(key))).url().toString();
            default -> throw new IllegalArgumentException("Workers read with GET and write with PUT.");
        };
    }

    public record Upload(String multipartId, UploadInstructions instructions) {}

    public Upload upload(String key, long size) {
        configured();
        if (size <= MULTIPART_THRESHOLD) return new Upload(null, instructions(key, size, null));
        String multipart = client.createMultipartUpload(request -> request.bucket(bucket).key(key)).uploadId();
        try {
            return new Upload(multipart, instructions(key, size, multipart));
        } catch (RuntimeException failure) {
            abort(key, multipart);
            throw failure;
        }
    }

    /**
     * Fresh signed URLs for an upload still under way (A-40): the same object, and for a multipart upload the
     * same upload id, so parts already sent keep their ETags.
     */
    public UploadInstructions renew(String key, long size, String multipart) {
        configured();
        if ((multipart == null) != (size <= MULTIPART_THRESHOLD)) {
            throw new IllegalStateException("The upload's multipart state does not match its size.");
        }
        return instructions(key, size, multipart);
    }

    /**
     * The parts a multipart upload already holds (review E-27), so a browser that lost its record of them (a reload)
     * sends only the missing ones. Empty for a single PUT, or an upload storage no longer knows.
     */
    public List<UploadInstructionsUploadedPartsInner> uploadedParts(String key, String multipart) {
        configured();
        if (multipart == null) return List.of();
        var out = new ArrayList<UploadInstructionsUploadedPartsInner>();
        try {
            for (var page : client.listPartsPaginator(request -> request.bucket(bucket).key(key).uploadId(multipart))) {
                for (var part : page.parts()) {
                    out.add(new UploadInstructionsUploadedPartsInner(part.partNumber(), part.eTag(), Math.toIntExact(part.size())));
                }
            }
        } catch (S3Exception failure) {
            if (failure.statusCode() == 404) return List.of();
            throw failure;
        }
        out.sort(Comparator.comparingInt(UploadInstructionsUploadedPartsInner::getPartNumber));
        return out;
    }

    private UploadInstructions instructions(String key, long size, String multipart) {
        var expiresAt = OffsetDateTime.now(ZoneOffset.UTC).plus(UPLOAD_TTL);
        if (multipart == null) {
            String url = presigner.presignPutObject(request -> request.signatureDuration(UPLOAD_TTL)
                    .putObjectRequest(object -> object.bucket(bucket).key(key).contentLength(size))).url().toString();
            return new UploadInstructions(UploadInstructions.MethodEnum.PUT, url).expiresAt(expiresAt);
        }
        var urls = new ArrayList<UploadInstructionsPartsInner>();
        int number = 1;
        for (long remaining = size; remaining > 0; remaining -= PART_SIZE) {
            final int part = number++;
            long bytes = Math.min(remaining, PART_SIZE);
            String url = presigner.presignUploadPart(request -> request.signatureDuration(UPLOAD_TTL)
                    .uploadPartRequest(object -> object.bucket(bucket).key(key).uploadId(multipart)
                            .partNumber(part).contentLength(bytes))).url().toString();
            urls.add(new UploadInstructionsPartsInner(part, url));
        }
        return new UploadInstructions(UploadInstructions.MethodEnum.PUT, urls.getFirst().getUrl())
                .expiresAt(expiresAt).partSizeBytes(PART_SIZE).parts(urls);
    }

    public void seal(String incoming, String source, String multipart, List<CompleteModelUploadRequestPartsInner> parts,
                     long expectedSize, boolean zip) {
        configured();
        if (multipart != null && head(incoming) == null) {
            var completed = completedParts(expectedSize, parts);
            try {
                client.completeMultipartUpload(request -> request.bucket(bucket).key(incoming).uploadId(multipart)
                        .multipartUpload(upload -> upload.parts(completed)));
            } catch (S3Exception failure) {
                if (failure.statusCode() == 404 && head(incoming) == null) throw missing();
                if (failure.statusCode() == 400) throw bad("upload_parts_invalid", "The uploaded parts do not match.");
                if (failure.statusCode() != 404) throw failure;
            }
        }
        HeadObjectResponse object = head(incoming);
        if (object == null) throw missing();
        if (object.contentLength() != expectedSize) throw bad("upload_size_mismatch", "The uploaded file size differs.");
        try (var stream = client.getObject(request -> request.bucket(bucket).key(incoming).ifMatch(object.eTag())
                .range("bytes=0-4095"))) {
            byte[] start = stream.readNBytes(4096);
            if (!hasHeader(start, zip)) throw bad("not_ifc", "The file is missing its IFC or IFCZIP header.");
        } catch (IOException failure) {
            throw new IllegalStateException("Cannot read upload header.", failure);
        } catch (S3Exception failure) {
            if (failure.statusCode() == 404 || failure.statusCode() == 412) throw missing();
            throw failure;
        }
        try {
            client.copyObject(request -> request.sourceBucket(bucket).sourceKey(incoming).copySourceIfMatch(object.eTag())
                    .destinationBucket(bucket).destinationKey(source));
        } catch (S3Exception failure) {
            if (failure.statusCode() == 404 || failure.statusCode() == 412) throw missing();
            throw failure;
        }
    }

    public URI download(String key, String cacheControl, String contentType) {
        configured();
        return URI.create(presigner.presignGetObject(request -> request.signatureDuration(DOWNLOAD_TTL)
                .getObjectRequest(object -> object.bucket(bucket).key(key)
                        .responseCacheControl(cacheControl).responseContentType(contentType))).url().toString());
    }

    public URI downloadAttachment(String key, String contentType, String fileName) {
        configured();
        String encoded = java.net.URLEncoder.encode(fileName, StandardCharsets.UTF_8).replace("+", "%20");
        return URI.create(presigner.presignGetObject(request -> request.signatureDuration(DOWNLOAD_TTL)
                .getObjectRequest(object -> object.bucket(bucket).key(key).responseCacheControl("private, no-store")
                        .responseContentDisposition("attachment; filename*=UTF-8''" + encoded)
                        .responseContentType(contentType))).url().toString());
    }

    public InputStream open(String key) {
        configured();
        return client.getObject(request -> request.bucket(bucket).key(key));
    }

    /** The object's content, or null when there is no such object (review D-48). */
    public InputStream openIfExists(String key) {
        configured();
        try {
            return client.getObject(request -> request.bucket(bucket).key(key));
        } catch (S3Exception failure) {
            if (failure.statusCode() == 404) return null;
            throw failure;
        }
    }

    /** The object's SHA-256 (lowercase hex), streamed: the same digest the engine records for a model's file. */
    public String sha256(String key) {
        try (InputStream data = open(key)) {
            var digest = java.security.MessageDigest.getInstance("SHA-256");
            byte[] buffer = new byte[1 << 20];
            for (int read; (read = data.read(buffer)) > 0;) digest.update(buffer, 0, read);
            return java.util.HexFormat.of().formatHex(digest.digest());
        } catch (java.io.IOException | java.security.NoSuchAlgorithmException failure) {
            throw new IllegalStateException("The stored file could not be read.", failure);
        }
    }

    public boolean exists(String key) {
        configured();
        return head(key) != null;
    }

    public void put(String key, String contentType, byte[] data) {
        configured();
        client.putObject(request -> request.bucket(bucket).key(key).contentType(contentType), RequestBody.fromBytes(data));
    }

    /**
     * Stores a local file (review D-48: an org's data export): one PUT up to 100 MiB, else a multipart upload in
     * 16 MiB parts (up to 10,000 parts), aborted when a part fails.
     */
    public void putFile(String key, String contentType, java.nio.file.Path file) {
        configured();
        long size;
        try {
            size = java.nio.file.Files.size(file);
        } catch (IOException failure) {
            throw new IllegalStateException("The file to store could not be read.", failure);
        }
        if (size <= MULTIPART_THRESHOLD) {
            client.putObject(request -> request.bucket(bucket).key(key).contentType(contentType), RequestBody.fromFile(file));
            return;
        }
        String upload = client.createMultipartUpload(request -> request.bucket(bucket).key(key).contentType(contentType)).uploadId();
        try (InputStream data = java.nio.file.Files.newInputStream(file)) {
            var parts = new ArrayList<CompletedPart>();
            byte[] buffer = new byte[PART_SIZE];
            for (int number = 1; ; number++) {
                int read = data.readNBytes(buffer, 0, PART_SIZE);
                if (read <= 0) break;
                int part = number;
                String etag = client.uploadPart(request -> request.bucket(bucket).key(key).uploadId(upload).partNumber(part)
                        .contentLength((long) read), RequestBody.fromBytes(java.util.Arrays.copyOf(buffer, read))).eTag();
                parts.add(CompletedPart.builder().partNumber(part).eTag(etag).build());
            }
            client.completeMultipartUpload(request -> request.bucket(bucket).key(key).uploadId(upload)
                    .multipartUpload(done -> done.parts(parts)));
        } catch (IOException | RuntimeException failure) {
            abort(key, upload);
            if (failure instanceof RuntimeException runtime) throw runtime;
            throw new IllegalStateException("The file could not be stored.", failure);
        }
    }

    public void delete(String key) {
        configured();
        client.deleteObject(request -> request.bucket(bucket).key(key));
    }

    public void deletePrefix(String prefix) {
        configured();
        // An organisation's artifacts, or one readiness check's (`readiness/{id}/`, the public check: no organisation).
        boolean org = prefix.startsWith("orgs/") && prefix.length() > "orgs/".length();
        boolean check = prefix.startsWith(READINESS_PREFIX) && prefix.length() > READINESS_PREFIX.length();
        if (!(org || check) || !prefix.endsWith("/")) {
            throw new IllegalArgumentException("Expected an organisation or readiness check artifact prefix.");
        }
        for (var page : client.listMultipartUploadsPaginator(request -> request.bucket(bucket).prefix(prefix))) {
            for (var upload : page.uploads()) abort(upload.key(), upload.uploadId());
        }
        BucketVersioningStatus versioning;
        try {
            versioning = client.getBucketVersioning(request -> request.bucket(bucket)).status();
        } catch (S3Exception failure) {
            if (failure.statusCode() != 501) throw failure;
            versioning = null;
        }
        if (versioning == BucketVersioningStatus.ENABLED || versioning == BucketVersioningStatus.SUSPENDED) {
            for (var page : client.listObjectVersionsPaginator(request -> request.bucket(bucket).prefix(prefix))) {
                var batch = new ArrayList<ObjectIdentifier>();
                page.versions().forEach(version -> batch.add(ObjectIdentifier.builder().key(version.key()).versionId(version.versionId()).build()));
                page.deleteMarkers().forEach(marker -> batch.add(ObjectIdentifier.builder().key(marker.key()).versionId(marker.versionId()).build()));
                deleteBatch(batch);
            }
        } else {
            for (var page : client.listObjectsV2Paginator(request -> request.bucket(bucket).prefix(prefix))) {
                deleteBatch(page.contents().stream().map(object -> ObjectIdentifier.builder().key(object.key()).build()).toList());
            }
        }
    }

    /** Deletes the objects under `prefix` last written before `before`, e.g. the throwaway preset templates. */
    public int deleteOlderThan(String prefix, java.time.Instant before) {
        configured();
        if (!prefix.endsWith("/") || !(prefix.startsWith("orgs/") || prefix.startsWith("system/") || prefix.equals(READINESS_PREFIX))) {
            throw new IllegalArgumentException("Expected an artifact prefix.");
        }
        int deleted = 0;
        for (var page : client.listObjectsV2Paginator(request -> request.bucket(bucket).prefix(prefix))) {
            var old = page.contents().stream().filter(object -> object.lastModified().isBefore(before))
                    .map(object -> ObjectIdentifier.builder().key(object.key()).build()).toList();
            deleteBatch(old);
            deleted += old.size();
        }
        return deleted;
    }

    private void deleteBatch(List<ObjectIdentifier> objects) {
        if (objects.isEmpty()) return;
        var result = client.deleteObjects(request -> request.bucket(bucket).delete(delete -> delete.objects(objects).quiet(true)));
        if (result.hasErrors() && !result.errors().isEmpty()) throw new IllegalStateException("Could not remove every storage object.");
    }

    public void abort(String key, String upload) {
        if (upload == null) return;
        configured();
        try {
            client.abortMultipartUpload(request -> request.bucket(bucket).key(key).uploadId(upload));
        } catch (S3Exception error) {
            if (error.statusCode() != 404) throw error;
        }
    }

    /** Where the public readiness check keeps a file while it is checked (no organisation, deleted within hours). */
    public static final String READINESS_PREFIX = "readiness/";

    public static String readinessPrefix(UUID check) {
        return READINESS_PREFIX + check + "/";
    }

    public static String orgPrefix(UUID org) {
        return "orgs/" + org + "/";
    }

    private HeadObjectResponse head(String key) {
        try {
            return client.headObject(request -> request.bucket(bucket).key(key));
        } catch (S3Exception failure) {
            if (failure.statusCode() == 404) return null;
            throw failure;
        }
    }

    private static List<CompletedPart> completedParts(long expectedSize, List<CompleteModelUploadRequestPartsInner> parts) {
        int expected = Math.toIntExact((expectedSize + PART_SIZE - 1) / PART_SIZE);
        if (parts == null || parts.size() != expected) throw bad("upload_parts_invalid", "Supply all uploaded parts.");
        var sorted = parts.stream().sorted(Comparator.comparingInt(CompleteModelUploadRequestPartsInner::getPartNumber)).toList();
        var completed = new ArrayList<CompletedPart>(expected);
        for (int index = 0; index < expected; index++) {
            var part = sorted.get(index);
            if (part.getPartNumber() != index + 1 || part.getEtag().isBlank()) {
                throw bad("upload_parts_invalid", "Part numbers and ETags must match the uploaded parts.");
            }
            completed.add(CompletedPart.builder().partNumber(index + 1).eTag(part.getEtag()).build());
        }
        return completed;
    }

    private static boolean hasHeader(byte[] start, boolean zip) {
        if (zip) return start.length >= 4 && start[0] == 'P' && start[1] == 'K' && start[2] == 3 && start[3] == 4;
        return new String(start, StandardCharsets.UTF_8).replaceFirst("^\uFEFF", "").stripLeading().startsWith("ISO-10303-21;");
    }

    private void configured() {
        if (client == null) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "storage_unavailable", "Object storage is not configured.", Map.of());
        }
    }

    private static ApiException missing() {
        return bad("upload_missing", "The uploaded file is missing or changed.");
    }

    private static ApiException bad(String code, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message, Map.of());
    }

    // The worker's presigner may be the same instance as the API's (one signing endpoint): close it once (review E-43).
    @SuppressWarnings("ReferenceEquality")
    @PreDestroy
    void close() {
        if (workerPresigner != null && workerPresigner != presigner) workerPresigner.close();
        if (presigner != null) presigner.close();
        if (client != null) client.close();
    }
}
