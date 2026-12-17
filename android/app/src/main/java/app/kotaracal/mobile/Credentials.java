package app.kotaracal.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;

/** Optional, device-bound credentials. Neither plaintext nor ciphertext enters the page. */
final class Credentials {
    private static final String ALIAS = "app.kotaracal.mobile.dav.v1";
    private final SharedPreferences prefs;

    Credentials(Context c) { prefs = c.getSharedPreferences("dav", Context.MODE_PRIVATE); }
    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return (SecretKey) ks.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    void forget(String id) { prefs.edit().remove(id).apply(); }

    void remember(String id, String url, String user, String password) throws Exception {
        store(id,new JSONArray().put(url).put(user).put(password));
    }

    // Two elements distinguish this payload from the original three DAV
    // fields. Only use a token with the encrypted record's own project.
    void rememberDida(String id, String project, String token) throws Exception {
        store(id,new JSONArray().put(project).put(token));
    }

    private void store(String id, JSONArray login) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
        byte[] plain = login.toString().getBytes(StandardCharsets.UTF_8);
        String encoded = Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+
                Base64.encodeToString(cipher.doFinal(plain),Base64.NO_WRAP);
        if (!prefs.edit().putString(id, encoded).commit()) throw new java.io.IOException();
    }

    JSONArray read(String id) {
        String encoded = prefs.getString(id, null);
        if (encoded != null) {
            try {
                String[] parts = encoded.split("\\.");
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
                cipher.updateAAD(id.getBytes(StandardCharsets.UTF_8));
                return new JSONArray(new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)), StandardCharsets.UTF_8));
            } catch (Exception e) {
                // The hardware key may no longer be available. Ask the user to re-enter.
            }
        }
        return new JSONArray();
    }
}
