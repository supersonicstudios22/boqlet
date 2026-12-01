package com.boqlet.api.identity;

import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.User;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class IdentityService {
    private final JdbcTemplate database;

    public IdentityService(JdbcTemplate database) {
        this.database = database;
    }

    public User user(UUID userId) {
        return database.queryForObject("""
                SELECT id, email, name, locale, platform_role FROM users WHERE id = ? AND deleted_at IS NULL
                """, IdentityService::mapUser, userId);
    }

    public boolean platformAdmin(UUID actor) {
        return Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM users WHERE id = ? AND platform_role = 'admin' AND deleted_at IS NULL)
                """, Boolean.class, actor));
    }

    public static User mapUser(ResultSet row, int index) throws SQLException {
        var user = new User(row.getObject("id", UUID.class), row.getString("email"), row.getString("name"),
                row.getString("locale"));
        String role = row.getString("platform_role");
        if (role != null) {
            user.setPlatformRole(User.PlatformRoleEnum.fromValue(role));
        }
        return user;
    }

    static String normalizeEmail(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }

    static ApiException failure(HttpStatus status, String code, String message) {
        return new ApiException(status, code, message, Map.of());
    }
}
