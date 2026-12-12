package org.s9veda.saicommons.sso

import android.content.Context
import android.content.pm.PackageManager
import android.os.Binder
import android.os.Build
import java.security.MessageDigest

/** Verifies peer package identity and APK signing certificate SHA-256 fingerprints. */
internal object SharedSsoTrust {
  val PEER_PACKAGES = listOf(
    "org.s9veda.saicommons",
    "org.s9veda.saibhajanstudio",
    "org.s9veda.saimantrajapam",
  )

  private val SHA256_REGEX = Regex("^[0-9a-f]{64}$")

  private fun parseSha256List(raw: String?): Set<String> {
    if (raw.isNullOrBlank()) return emptySet()
    return raw.split(',', ';', '\n', ' ')
      .map { it.replace(":", "").trim().lowercase() }
      .filter { SHA256_REGEX.matches(it) }
      .toSet()
  }

  private fun resourceAllowedSha256(context: Context): Set<String> {
    val resId = context.resources.getIdentifier("saicommons_sso_allowed_sha256", "string", context.packageName)
    if (resId == 0) return emptySet()
    return try {
      parseSha256List(context.getString(resId))
    } catch (_: Throwable) {
      emptySet()
    }
  }

  private fun packageSha256s(context: Context, packageName: String): Set<String> {
    val pm = context.packageManager
    val signatures = try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        val info = pm.getPackageInfo(packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        val signingInfo = info.signingInfo ?: return emptySet()
        if (signingInfo.hasMultipleSigners()) signingInfo.apkContentsSigners.orEmpty()
        else signingInfo.signingCertificateHistory.orEmpty()
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(packageName, PackageManager.GET_SIGNATURES).signatures.orEmpty()
      }
    } catch (_: Throwable) {
      return emptySet()
    }
    if (signatures.isEmpty()) return emptySet()
    val digest = MessageDigest.getInstance("SHA-256")
    return signatures.map { sig ->
      digest.digest(sig.toByteArray()).joinToString("") { "%02x".format(it) }
    }.toSet()
  }

  private fun trustedSha256s(context: Context): Set<String> =
    packageSha256s(context, context.packageName) +
      resourceAllowedSha256(context) +
      parseSha256List(SharedSsoStore.getAllowedSha256(context))

  fun isAuthorizedPackage(context: Context, packageName: String): Boolean {
    if (packageName !in PEER_PACKAGES) return false
    val peerCerts = packageSha256s(context, packageName)
    if (peerCerts.isEmpty()) return false
    val trusted = trustedSha256s(context)
    return peerCerts.any { it in trusted }
  }

  fun verifyCaller(context: Context, callingPackage: String?) {
    val callingUid = Binder.getCallingUid()
    if (callingUid == android.os.Process.myUid()) return
    val packagesForUid = context.packageManager.getPackagesForUid(callingUid).orEmpty().toList()
    if (packagesForUid.isEmpty()) {
      throw SecurityException("Unable to resolve calling package for UID $callingUid")
    }
    if (callingPackage != null && callingPackage !in packagesForUid) {
      throw SecurityException("Calling package $callingPackage does not match UID $callingUid")
    }
    val candidate = callingPackage ?: packagesForUid.firstOrNull { it in PEER_PACKAGES }
    if (candidate == null || !isAuthorizedPackage(context, candidate)) {
      throw SecurityException("Unauthorized SSO caller: ${candidate ?: packagesForUid.joinToString(",")}")
    }
  }
}
