package ai.ghostaff.tabhold

import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.widget.TextView
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.WeakHashMap

// A long press on a tab of the system tab bar (Material's bottom navigation, which
// react-native-screens' native tabs use): says which tab, by its label. It replaces the tab's
// tooltip, which only repeated the label. The bar rebuilds its tabs when they change, so each new
// one is hooked as it appears.
class TabHoldModule : Module() {
  private val hooked = WeakHashMap<View, Boolean>()
  private val watched = WeakHashMap<View, Boolean>()

  override fun definition() = ModuleDefinition {
    Name("TabHold")
    Events("onTabHold")

    Function("start") {
      appContext.currentActivity?.runOnUiThread { attach(20) }
    }
  }

  private fun attach(tries: Int) {
    val root = appContext.currentActivity?.window?.decorView ?: return
    val menus = mutableListOf<ViewGroup>()
    findMenus(root, menus)
    for (menu in menus) {
      hook(menu)
      if (watched.put(menu, true) == null) {
        menu.viewTreeObserver.addOnGlobalLayoutListener(ViewTreeObserver.OnGlobalLayoutListener { hook(menu) })
      }
    }
    if (menus.isEmpty() && tries > 0) root.postDelayed({ attach(tries - 1) }, 300)
  }

  /** The menu views of the bottom bars: Material's NavigationBarMenuView, whose children are the tabs. */
  private fun findMenus(view: View, out: MutableList<ViewGroup>) {
    if (view is ViewGroup && isMenu(view)) {
      out.add(view)
      return
    }
    if (view is ViewGroup) for (i in 0 until view.childCount) findMenus(view.getChildAt(i), out)
  }

  private fun isMenu(view: View): Boolean {
    var c: Class<*>? = view.javaClass
    while (c != null) {
      if (c.name == "com.google.android.material.navigation.NavigationBarMenuView") return true
      c = c.superclass
    }
    return false
  }

  private fun hook(menu: ViewGroup) {
    for (i in 0 until menu.childCount) {
      val tab = menu.getChildAt(i)
      if (hooked.put(tab, true) != null) continue
      tab.setOnLongClickListener {
        sendEvent("onTabHold", mapOf("label" to labelOf(it)))
        true
      }
    }
  }

  private fun labelOf(tab: View): String {
    val texts = mutableListOf<String>()
    collectTexts(tab, texts)
    return texts.firstOrNull() ?: tab.contentDescription?.toString() ?: ""
  }

  private fun collectTexts(view: View, out: MutableList<String>) {
    if (view is TextView && !view.text.isNullOrBlank()) out.add(view.text.toString())
    if (view is ViewGroup) for (i in 0 until view.childCount) collectTexts(view.getChildAt(i), out)
  }
}
