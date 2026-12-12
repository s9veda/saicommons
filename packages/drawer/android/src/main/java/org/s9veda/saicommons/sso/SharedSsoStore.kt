package org.s9veda.saicommons.sso

import android.content.Context
import android.os.Bundle
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class SsoRecord(
  val ssoToken: String? = null,
  val ssoMarker: String? = null,
  val updatedAtMs: Long = 0L,
  val clearedAtMs: Long = 0L,
) {
  val eventTimeMs: Long
    get() = maxOf(updatedAtMs, clearedAtMs)

  val isTombstone: Boolean
    get() = clearedAtMs > 0L && clearedAtMs >= updatedAtMs && ssoToken == null

  fun toBundle(): Bundle = Bundle().apply {
    putString(KEY_SSO_TOKEN, ssoToken)
    putString(KEY_SSO_MARKER, ssoMarker)
    putLong(KEY_UPDATED_AT_MS, updatedAtMs)
    putLong(KEY_CLEARED_AT_MS, clearedAtMs)
  }

  companion object {
    const val KEY_SSO_TOKEN = "ssoToken"
    const val KEY_SSO_MARKER = "ssoMarker"
    const val KEY_UPDATED_AT_MS = "updatedAtMs"
    const val KEY_CLEARED_AT_MS = "clearedAtMs"

    fun fromBundle(bundle: Bundle?): SsoRecord? {
      if (bundle == null) return null
      return SsoRecord(
        ssoToken = bundle.getString(KEY_SSO_TOKEN),
        ssoMarker = bundle.getString(KEY_SSO_MARKER),
        updatedAtMs = bundle.getLong(KEY_UPDATED_AT_MS, 0L),
        clearedAtMs = bundle.getLong(KEY_CLEARED_AT_MS, 0L),
      )
    }
  }
}

/** Encrypted local store for the shared Android SSO token and sign-out tombstone. */
internal object SharedSsoStore {
  private const val PREFS_NAME = "org.s9veda.saicommons.sso_prefs"
  private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
  private const val KEY_ALIAS = "org.s9veda.saicommons.sso.aes"
  private const val TRANSFORMATION = "AES/GCM/NoPadding"
  private const val GCM_TAG_BITS = 128

  private const val PREF_ENC_TOKEN = "enc_sso_token"
  private const val PREF_MARKER = "sso_marker"
  private const val PREF_UPDATED_AT = "updated_at_ms"
  private const val PREF_CLEARED_AT = "cleared_at_ms"
  private const val PREF_ALLOWED_SHA256 = "allowed_sha256"

  private val lock = Any()

  private fun prefs(context: Context) =
    context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  private fun getOrCreateKey(): SecretKey {
    val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
    val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
    if (existing != null) return existing
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
    val spec = KeyGenParameterSpec.Builder(
      KEY_ALIAS,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
    )
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    generator.init(spec)
    return generator.generateKey()
  }

  private fun encrypt(plaintext: String): String {
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
    val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
    val ciphertext = Base64.encodeToString(cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    return "$iv.$ciphertext"
  }

  private fun decrypt(encoded: String): String? {
    val dot = encoded.indexOf('.')
    if (dot <= 0) return null
    val iv = Base64.decode(encoded.substring(0, dot), Base64.NO_WRAP)
    val ciphertext = Base64.decode(encoded.substring(dot + 1), Base64.NO_WRAP)
    val cipher = Cipher.getInstance(TRANSFORMATION)
    cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(GCM_TAG_BITS, iv))
    return String(cipher.doFinal(ciphertext), Charsets.UTF_8)
  }

  fun readLocal(context: Context): SsoRecord = synchronized(lock) {
    val store = prefs(context)
    val encToken = store.getString(PREF_ENC_TOKEN, null)
    val marker = store.getString(PREF_MARKER, null)
    val updatedAt = store.getLong(PREF_UPDATED_AT, 0L)
    val clearedAt = store.getLong(PREF_CLEARED_AT, 0L)
    if (encToken == null || marker == null) {
      return@synchronized SsoRecord(null, null, updatedAt, clearedAt)
    }
    return@synchronized try {
      val token = decrypt(encToken)
      if (token.isNullOrEmpty()) {
        SsoRecord(null, null, 0L, clearedAt)
      } else {
        SsoRecord(token, marker, updatedAt, clearedAt)
      }
    } catch (_: Throwable) {
      store.edit()
        .remove(PREF_ENC_TOKEN)
        .remove(PREF_MARKER)
        .putLong(PREF_UPDATED_AT, 0L)
        .apply()
      SsoRecord(null, null, 0L, clearedAt)
    }
  }

  fun readBundle(context: Context): Bundle = readLocal(context).toBundle()

  fun writeSession(context: Context, ssoToken: String, ssoMarker: String, updatedAtMs: Long) = synchronized(lock) {
    val encrypted = encrypt(ssoToken)
    prefs(context).edit()
      .putString(PREF_ENC_TOKEN, encrypted)
      .putString(PREF_MARKER, ssoMarker)
      .putLong(PREF_UPDATED_AT, updatedAtMs)
      .putLong(PREF_CLEARED_AT, 0L)
      .apply()
  }

  fun writeTombstone(context: Context, clearedAtMs: Long) = synchronized(lock) {
    prefs(context).edit()
      .remove(PREF_ENC_TOKEN)
      .remove(PREF_MARKER)
      .putLong(PREF_UPDATED_AT, 0L)
      .putLong(PREF_CLEARED_AT, clearedAtMs)
      .apply()
  }

  fun setAllowedSha256(context: Context, csv: String) = synchronized(lock) {
    prefs(context).edit().putString(PREF_ALLOWED_SHA256, csv).apply()
  }

  fun getAllowedSha256(context: Context): String = synchronized(lock) {
    prefs(context).getString(PREF_ALLOWED_SHA256, "") ?: ""
  }
}
