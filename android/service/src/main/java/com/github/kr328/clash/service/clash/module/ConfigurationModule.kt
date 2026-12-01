package com.github.kr328.clash.service.clash.module

import android.app.Service
import com.github.kr328.clash.common.constants.Intents
import com.github.kr328.clash.common.log.Log
import com.github.kr328.clash.core.Clash
import com.github.kr328.clash.core.model.Proxy
import com.github.kr328.clash.core.model.ProxySort
import com.github.kr328.clash.service.StatusProvider
import com.github.kr328.clash.service.data.ImportedDao
import com.github.kr328.clash.service.data.Selection
import com.github.kr328.clash.service.data.SelectionDao
import com.github.kr328.clash.service.store.ServiceStore
import com.github.kr328.clash.service.util.importedDir
import com.github.kr328.clash.service.util.sendProfileLoaded
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.selects.select
import java.util.*

class ConfigurationModule(service: Service) : Module<ConfigurationModule.LoadException>(service) {
    data class LoadException(val message: String)

    private val store = ServiceStore(service)
    private val reload = Channel<Unit>(Channel.CONFLATED)

    override suspend fun run() {
        val broadcasts = receiveBroadcast {
            addAction(Intents.ACTION_PROFILE_CHANGED)
            addAction(Intents.ACTION_OVERRIDE_CHANGED)
        }

        var loaded: UUID? = null

        reload.trySend(Unit)

        while (true) {
            val changed: UUID? = select {
                broadcasts.onReceive {
                    if (it.action == Intents.ACTION_PROFILE_CHANGED)
                        UUID.fromString(it.getStringExtra(Intents.EXTRA_UUID))
                    else
                        null
                }
                reload.onReceive {
                    null
                }
            }

            try {
                val current = store.activeProfile
                    ?: throw NullPointerException("No profile selected")

                if (current == loaded && changed != null && changed != loaded)
                    continue

                loaded = current

                val active = ImportedDao().queryByUUID(current)
                    ?: throw NullPointerException("No profile selected")

                Clash.setAgeSecretKey(active.ageSecretKey?.takeIf { it.isNotBlank() })

                Clash.load(service.importedDir.resolve(active.uuid.toString())).await()

                val selections = SelectionDao().querySelections(active.uuid)
                val remove = selections
                    .filterNot { Clash.patchSelector(it.proxy, it.selected) }
                    .map { it.proxy }

                SelectionDao().removeSelections(active.uuid, remove)
                val kept = selections.map { it.proxy }.toSet() - remove.toSet()
                selectUsableProxy(active.uuid, kept)

                StatusProvider.currentProfile = active.name

                service.sendProfileLoaded(current)

                Log.d("Profile ${active.name} loaded")
            } catch (e: Exception) {
                return enqueueEvent(LoadException(e.message ?: "Unknown"))
            }
        }
    }

    private fun selectUsableProxy(uuid: UUID, alreadyChosen: Set<String>) {
        val names = try {
            Clash.queryGroupNames(false)
        } catch (e: Exception) {
            Log.w("query groups: $e")
            return
        }
        for (name in names) {
            if (name.equals("GLOBAL", true) || name in alreadyChosen) continue
            val group = try {
                Clash.queryGroup(name, ProxySort.Default)
            } catch (e: Exception) {
                continue
            }
            if (!group.type.equals("Selector", true) && !group.type.equals("select", true)) continue
            val current = group.proxies.find { it.name == group.now }
            if (current != null && isUsableProxy(current)) continue
            val pick = group.proxies.firstOrNull { isUsableProxy(it) } ?: continue
            if (!Clash.patchSelector(name, pick.name)) continue
            SelectionDao().setSelected(Selection(uuid, name, pick.name))
        }
    }

    private fun isUsableProxy(proxy: Proxy): Boolean {
        if (proxy.isGroup) return false
        val type = proxy.type.lowercase()
        if (type == "direct" || type == "reject" || type == "compatible" || type == "pass") return false
        val name = proxy.name.trim()
        if (name.equals("DIRECT", true) || name.equals("REJECT", true) || name == "直连" || name == "拒绝") return false
        return !INFO_NODE.containsMatchIn(name)
    }

    private companion object {
        val INFO_NODE = Regex("账户|剩余流量|套餐到期|到期时间|官网|客服|流量[:：]|到期[:：]")
    }
}
