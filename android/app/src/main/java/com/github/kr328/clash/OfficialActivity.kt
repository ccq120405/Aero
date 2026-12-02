package com.github.kr328.clash

import android.net.Uri
import com.github.kr328.clash.design.OfficialDesign
import com.github.kr328.clash.design.R
import com.github.kr328.clash.design.store.UiStore
import com.github.kr328.clash.util.withProfile
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class OfficialActivity : BaseActivity<OfficialDesign>() {
    override suspend fun main() {
        val store = UiStore(this)
        val fixed = normalizeSite(getString(R.string.official_url))
        lateinit var design: OfficialDesign
        design = OfficialDesign(this) { raw ->
            if (fixed.isNotEmpty()) {
                design.setAddress(fixed)
                return@OfficialDesign
            }
            val site = normalizeSite(raw)
            if (site.isEmpty()) {
                // OfficialDesign.onSave is not a suspend lambda; resolve subscription site on the activity scope.
                launch {
                    design.setAddress(currentSite(store, fixed))
                }
                return@OfficialDesign
            }
            store.officialSite = site
            design.setAddress(site)
        }

        setContentDesign(design)
        design.setLocked(fixed.isNotEmpty())
        design.setAddress(currentSite(store, fixed))

        while (isActive) {
            events.receive()
        }
    }

    private suspend fun currentSite(store: UiStore, fixed: String): String {
        if (fixed.isNotEmpty()) return fixed
        return store.officialSite.ifBlank { subscriptionSite() }
    }

    private suspend fun subscriptionSite(): String {
        return withProfile {
            queryAll().asSequence()
                .mapNotNull { normalizeSite(it.source, originOnly = true).ifBlank { null } }
                .firstOrNull()
                .orEmpty()
        }
    }

    companion object {
        fun normalizeSite(raw: String?, originOnly: Boolean = false): String {
            val value = raw?.trim().orEmpty()
            if (value.isEmpty()) return ""
            return try {
                val withScheme = if (value.startsWith("http://", true) || value.startsWith("https://", true)) {
                    value
                } else {
                    "https://$value"
                }
                val uri = Uri.parse(withScheme)
                val scheme = uri.scheme?.lowercase().orEmpty()
                if (scheme != "http" && scheme != "https") return ""
                if (!uri.userInfo.isNullOrEmpty()) return ""
                val host = uri.host?.trim().orEmpty()
                if (host.isEmpty()) return ""
                val origin = "${uri.scheme}://$host" + if (uri.port != -1) ":${uri.port}" else ""
                if (originOnly) return origin
                val path = uri.encodedPath.orEmpty()
                val query = uri.encodedQuery?.let { "?$it" }.orEmpty()
                if (path.isEmpty() || path == "/") origin else origin + path.trimEnd('/') + query
            } catch (_: Exception) {
                ""
            }
        }
    }
}
