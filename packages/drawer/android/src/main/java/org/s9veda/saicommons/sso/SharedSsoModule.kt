package org.s9veda.saicommons.sso

import android.net.Uri
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SharedSsoModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SaiCommonsSharedSso")

    Function("setAllowedSha256") { csv: String ->
      val ctx = appContext.reactContext ?: return@Function null
      SharedSsoStore.setAllowedSha256(ctx, csv)
      return@Function null
    }

    AsyncFunction("syncSsoState") {
      val ctx = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val local = SharedSsoStore.readLocal(ctx)
      var newest = local

      for (pkg in SharedSsoTrust.PEER_PACKAGES) {
        if (pkg == ctx.packageName) continue
        if (!SharedSsoTrust.isAuthorizedPackage(ctx, pkg)) continue
        val peer = try {
          val uri = Uri.parse("content://$pkg.saicommons.sso")
          val bundle = ctx.contentResolver.call(uri, SharedSsoProvider.METHOD_GET, null, null)
          SsoRecord.fromBundle(bundle)
        } catch (_: Throwable) {
          null
        } ?: continue

        if (peer.eventTimeMs > newest.eventTimeMs || (peer.eventTimeMs == newest.eventTimeMs && peer.isTombstone)) {
          newest = peer
        }
      }

      if (newest.eventTimeMs == 0L) {
        return@AsyncFunction mapOf(
          "ssoToken" to null,
          "ssoMarker" to null,
          "isTombstone" to false,
          "updatedAtMs" to 0.0,
          "clearedAtMs" to 0.0,
        )
      }

      if (newest.isTombstone) {
        if (newest.clearedAtMs > local.clearedAtMs || local.ssoToken != null) {
          SharedSsoStore.writeTombstone(ctx, newest.clearedAtMs)
        }
        return@AsyncFunction mapOf(
          "ssoToken" to null,
          "ssoMarker" to null,
          "isTombstone" to true,
          "updatedAtMs" to 0.0,
          "clearedAtMs" to newest.clearedAtMs.toDouble(),
        )
      }

      val token = newest.ssoToken
      val marker = newest.ssoMarker
      if (token != null && marker != null) {
        if (local.ssoMarker != marker || local.updatedAtMs != newest.updatedAtMs) {
          SharedSsoStore.writeSession(ctx, token, marker, newest.updatedAtMs)
        }
        return@AsyncFunction mapOf(
          "ssoToken" to token,
          "ssoMarker" to marker,
          "isTombstone" to false,
          "updatedAtMs" to newest.updatedAtMs.toDouble(),
          "clearedAtMs" to 0.0,
        )
      }

      return@AsyncFunction mapOf(
        "ssoToken" to null,
        "ssoMarker" to null,
        "isTombstone" to false,
        "updatedAtMs" to 0.0,
        "clearedAtMs" to 0.0,
      )
    }

    AsyncFunction("writeSsoSession") { ssoToken: String, ssoMarker: String ->
      val ctx = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      SharedSsoStore.writeSession(ctx, ssoToken, ssoMarker, System.currentTimeMillis())
      return@AsyncFunction ssoMarker
    }

    AsyncFunction("clearSsoSession") {
      val ctx = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      SharedSsoStore.writeTombstone(ctx, System.currentTimeMillis())
      return@AsyncFunction null
    }
  }
}
