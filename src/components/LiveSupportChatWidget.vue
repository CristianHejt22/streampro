<script setup>
import { ref, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useAdminStore, useResellerStore, OFFICIAL_PROVIDER_WHATSAPP } from '../store/admin'
import { loadDb, DB_KEYS } from '../services/db'
import { playNotificationSound } from '../services/notifications'

const route = useRoute()
const adminStore = useAdminStore()
const resellerStore = useResellerStore()

const STORAGE_KEY = 'streamepro_live_chat_meta_v1'

function loadChatMeta() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    if (parsed && typeof parsed === 'object' && parsed.sessionKey) return parsed
  } catch {}
  const generated = {
    sessionKey: `CHAT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
    activeTicketId: '',
    guestName: '',
    guestPhone: ''
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(generated))
  } catch {}
  return generated
}

function saveChatMeta(meta) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(meta))
  } catch {}
}

const initialMeta = loadChatMeta()
const sessionKey = ref(initialMeta.sessionKey)
const activeTicketId = ref(initialMeta.activeTicketId || '')
const guestName = ref(initialMeta.guestName || '')
const guestPhone = ref(initialMeta.guestPhone || '')

const isOpen = ref(false)
const draftMessage = ref('')
const selectedTopic = ref('Consulta Streaming')
const messagesContainerRef = ref(null)

const isAdminRoute = computed(() => {
  const p = String(route.path || '').toLowerCase()
  return p.startsWith('/myprove') || p.startsWith('/myprov') || p.startsWith('/proveedor') || p.startsWith('/admin') || p.startsWith('/prove')
})

const currentIdentity = computed(() => {
  if (resellerStore.isAuthenticated && resellerStore.sessionUser) {
    const res = resellerStore.sessionUser
    return {
      role: 'reseller',
      name: res.storeName || res.name || 'Distribuidor Oficial',
      phone: res.contactNumber || '',
      clientNumber: res.id || '',
      resellerId: res.id || 'DIRECT',
      resellerName: res.storeName || res.name || ''
    }
  }
  const savedCustomer = loadDb(DB_KEYS.CUSTOMER_PROFILE, null)
  if (savedCustomer && (savedCustomer.name || savedCustomer.clientNumber)) {
    return {
      role: 'client',
      name: savedCustomer.name || guestName.value || 'Cliente StreamePro',
      phone: savedCustomer.phone || guestPhone.value || '',
      clientNumber: savedCustomer.clientNumber || 'CLI',
      resellerId: 'DIRECT',
      resellerName: ''
    }
  }
  return {
    role: 'client',
    name: guestName.value.trim() || 'Visitante Web',
    phone: guestPhone.value.trim() || '',
    clientNumber: 'WEB',
    resellerId: 'DIRECT',
    resellerName: ''
  }
})

// Hilo de chat en vivo asociado al visitante / cliente / revendedor actual
const activeChatTicket = computed(() => {
  const tickets = Array.isArray(adminStore.supportTickets) ? adminStore.supportTickets : []
  if (activeTicketId.value) {
    const byId = tickets.find(t => t.id === activeTicketId.value)
    if (byId) return byId
  }
  const bySession = tickets.find(t => t.sessionKey && t.sessionKey === sessionKey.value)
  if (bySession) return bySession

  if (currentIdentity.value.role === 'reseller' && currentIdentity.value.resellerId !== 'DIRECT') {
    return tickets.find(t => t.type === 'live_chat' && t.resellerId === currentIdentity.value.resellerId) || null
  }
  const cleanPhone = String(currentIdentity.value.phone || '').replace(/\D/g, '')
  if (cleanPhone.length >= 8) {
    return tickets.find(t => t.type === 'live_chat' && String(t.phone || '').replace(/\D/g, '') === cleanPhone) || null
  }
  return null
})

const threadMessages = computed(() => {
  const t = activeChatTicket.value
  if (!t) return []
  if (Array.isArray(t.messages) && t.messages.length > 0) return t.messages
  const list = []
  if (t.message) {
    list.push({
      id: `init-${t.id}`,
      senderRole: t.sourceRole || 'client',
      senderName: t.clientName || 'Cliente',
      text: t.message,
      timeLabel: t.dateLabel || ''
    })
  }
  if (t.adminReply) {
    list.push({
      id: `rep-${t.id}`,
      senderRole: 'admin',
      senderName: 'Soporte Oficial StreamePro',
      text: t.adminReply,
      timeLabel: ''
    })
  }
  return list
})

const unreadRepliesCount = computed(() => {
  return Number(activeChatTicket.value?.unreadByClient || 0)
})

const supportWhatsappUrl = computed(() => {
  const raw = adminStore.providerBankInfo?.whatsapp || adminStore.adminAuth?.whatsapp || OFFICIAL_PROVIDER_WHATSAPP
  const digits = String(raw || '').replace(/\D/g, '')
  const msg = `Hola Soporte StreamePro! Te escribo desde el Chat Web (${currentIdentity.value.name}).`
  return `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
})

const scrollMessagesToBottom = async () => {
  await nextTick()
  const el = messagesContainerRef.value
  if (el) el.scrollTop = el.scrollHeight
}

watch(
  () => threadMessages.value.length,
  (newLen, oldLen) => {
    if (isOpen.value) {
      scrollMessagesToBottom()
      if (activeChatTicket.value?.id) {
        adminStore.markSupportChatRead(activeChatTicket.value.id, 'client')
      }
    }
    if (newLen > oldLen && newLen > 0) {
      const latest = threadMessages.value[newLen - 1]
      if (latest && latest.senderRole === 'admin') {
        playNotificationSound('support')
      }
    }
  }
)

watch(isOpen, (open) => {
  if (open) {
    scrollMessagesToBottom()
    if (activeChatTicket.value?.id) {
      adminStore.markSupportChatRead(activeChatTicket.value.id, 'client')
    }
  }
})

const persistMetaState = () => {
  saveChatMeta({
    sessionKey: sessionKey.value,
    activeTicketId: activeTicketId.value,
    guestName: guestName.value,
    guestPhone: guestPhone.value
  })
}

const quickTopics = [
  { label: '🎬 Precios / Ahorro Streaming', prompt: 'Hola! Quiero consultar disponibilidad y precios de suscripciones Streaming.' },
  { label: '🔧 Código / Hogar Netflix', prompt: 'Hola! Necesito ayuda o actualización de hogar para mi cuenta activa.' },
  { label: '🎮 Consulta / Pedido Juego', prompt: 'Hola! Quiero consultar por un videojuego digital para mi consola.' },
  { label: '🤝 Quiero ser Aliado Streaming', prompt: 'Hola! Me interesa sumarme al sistema de Aliados Revendedores de Streaming.' }
]

const sendChat = (overrideText = '') => {
  const txt = String(overrideText || draftMessage.value || '').trim()
  if (!txt) return

  persistMetaState()
  const idInfo = currentIdentity.value
  const res = adminStore.sendSupportChatMessage({
    ticketId: activeChatTicket.value?.id || activeTicketId.value || '',
    senderRole: idInfo.role,
    senderName: idInfo.name,
    phone: idInfo.phone,
    clientNumber: idInfo.clientNumber,
    resellerId: idInfo.resellerId,
    resellerName: idInfo.resellerName,
    category: 'support',
    subject: `Chat en Vivo · ${selectedTopic.value}`,
    text: txt,
    type: 'live_chat',
    sessionKey: sessionKey.value
  })

  if (res?.success && res.ticket?.id) {
    activeTicketId.value = res.ticket.id
    persistMetaState()
    if (!overrideText) draftMessage.value = ''
    scrollMessagesToBottom()
  }
}

const handleTopicClick = (topic) => {
  selectedTopic.value = topic.label
  if (threadMessages.value.length === 0) {
    sendChat(topic.prompt)
  } else {
    draftMessage.value = topic.prompt
  }
}

const startFreshChat = () => {
  const nextSession = `CHAT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
  sessionKey.value = nextSession
  activeTicketId.value = ''
  persistMetaState()
}

const handleOpenEvent = (ev) => {
  isOpen.value = true
  if (ev?.detail?.topic) selectedTopic.value = String(ev.detail.topic)
  if (ev?.detail?.prefill) draftMessage.value = String(ev.detail.prefill)
  scrollMessagesToBottom()
}

onMounted(() => {
  if (typeof window !== 'undefined') {
    window.addEventListener('streamepro:open-live-chat', handleOpenEvent)
  }
})

onUnmounted(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('streamepro:open-live-chat', handleOpenEvent)
  }
})
</script>

<template>
  <div v-if="!isAdminRoute" class="relative pointer-events-none">
    <!-- Botón Flotante Compacto para Abrir Chat -->
    <button
      v-if="!isOpen"
      type="button"
      @click="isOpen = true"
      class="pointer-events-auto group flex items-center gap-2 bg-slate-900/95 hover:bg-slate-800 border border-cyan-500/45 hover:border-cyan-400 text-white rounded-full px-3 py-2 sm:px-3.5 sm:py-2.5 shadow-[0_6px_22px_rgba(34,211,238,0.28)] backdrop-blur-xl transition-all hover:scale-105 active:scale-95 cursor-pointer relative"
      title="Abrir Chat en Vivo de Soporte StreamePro"
      aria-label="Abrir Chat en Vivo de Soporte"
    >
      <span class="relative flex h-2.5 w-2.5 shrink-0">
        <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
        <span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-cyan-400"></span>
      </span>
      <svg class="w-4 h-4 text-cyan-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/>
      </svg>
      <span class="text-[11px] sm:text-xs font-black tracking-tight">Chat Soporte</span>
      <span
        v-if="unreadRepliesCount > 0"
        class="bg-cyan-400 text-slate-950 text-[10px] font-black min-w-5 h-5 px-1.5 rounded-full flex items-center justify-center font-mono shadow animate-bounce"
      >
        {{ unreadRepliesCount }}
      </span>
    </button>

    <!-- Ventana Flotante del Chat en Vivo -->
    <Transition name="fade">
      <div
        v-if="isOpen"
        class="pointer-events-auto fixed inset-x-3 bottom-[84px] sm:bottom-20 sm:left-6 sm:right-auto sm:w-[375px] max-h-[72vh] sm:max-h-[540px] flex flex-col bg-slate-950/95 border border-cyan-500/40 rounded-3xl shadow-[0_20px_60px_rgba(0,0,0,0.78)] backdrop-blur-2xl overflow-hidden z-[65]"
      >
        <!-- Header del Chat -->
        <div class="bg-gradient-to-r from-slate-900 via-emerald-950/40 to-slate-900 px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0 relative">
              <span class="text-base">💬</span>
              <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-slate-950"></span>
            </div>
            <div class="min-w-0">
              <h3 class="text-xs sm:text-sm font-black text-white truncate">Soporte en Vivo StreamePro</h3>
              <p class="text-[10px] text-emerald-400 font-semibold flex items-center gap-1 truncate">
                <span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                <span v-if="activeChatTicket">Ticket #{{ activeChatTicket.id }} · {{ activeChatTicket.status }}</span>
                <span v-else>En línea · Respuesta rápida</span>
              </p>
            </div>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            <a
              :href="supportWhatsappUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/30 text-[10px] font-bold transition"
              title="Continuar por WhatsApp"
            >
              📱 WA
            </a>
            <button
              v-if="activeChatTicket"
              type="button"
              @click="startFreshChat"
              class="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-bold transition cursor-pointer"
              title="Iniciar nueva conversación"
            >
              ➕ Nuevo
            </button>
            <button
              type="button"
              @click="isOpen = false"
              class="w-7 h-7 rounded-lg bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center text-xs font-bold cursor-pointer"
              title="Minimizar chat"
            >
              ✕
            </button>
          </div>
        </div>

        <!-- Datos opcionales de identificación rápida (si no hay sesión guardada) -->
        <div
          v-if="!resellerStore.isAuthenticated && currentIdentity.clientNumber === 'WEB'"
          class="bg-slate-900/70 px-3.5 py-2 border-b border-slate-800/80 grid grid-cols-2 gap-2 text-[11px] shrink-0"
        >
          <input
            v-model="guestName"
            @blur="persistMetaState"
            type="text"
            placeholder="Tu nombre (opcional)"
            class="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-500 outline-none focus:border-emerald-400"
          />
          <input
            v-model="guestPhone"
            @blur="persistMetaState"
            type="tel"
            placeholder="WhatsApp (para avisarte)"
            class="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-white placeholder-slate-500 font-mono outline-none focus:border-emerald-400"
          />
        </div>

        <!-- Área de Mensajes -->
        <div
          ref="messagesContainerRef"
          class="flex-1 overflow-y-auto p-3.5 space-y-2.5 custom-scrollbar min-h-[200px]"
        >
          <!-- Bienvenida cuando no hay mensajes -->
          <div v-if="threadMessages.length === 0" class="space-y-3">
            <div class="bg-slate-900/80 border border-slate-800 rounded-2xl p-3 text-xs text-slate-300 space-y-1">
              <p class="font-black text-emerald-400">👋 ¡Hola {{ currentIdentity.name }}!</p>
              <p class="leading-relaxed text-[11px] text-slate-300">
                Escribenos aquí directamente. Tu consulta llega al instante al Panel y al bot de Soporte. Elige un tema rápido o redacta tu mensaje:
              </p>
            </div>
            <div class="flex flex-wrap gap-1.5">
              <button
                v-for="(q, idx) in quickTopics"
                :key="idx"
                type="button"
                @click="handleTopicClick(q)"
                class="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-emerald-500/15 border border-slate-800 hover:border-emerald-500/40 text-slate-200 hover:text-emerald-300 transition text-left cursor-pointer"
              >
                {{ q.label }}
              </button>
            </div>
          </div>

          <!-- Lista de mensajes en vivo -->
          <div
            v-for="msg in threadMessages"
            :key="msg.id"
            :class="['flex flex-col', msg.senderRole === 'admin' ? 'items-start' : 'items-end']"
          >
            <div
              :class="[
                'max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow',
                msg.senderRole === 'admin'
                  ? 'bg-slate-900 border border-emerald-500/35 text-slate-100 rounded-tl-sm'
                  : 'bg-sky-600/25 border border-sky-400/40 text-white rounded-tr-sm'
              ]"
            >
              <div class="flex items-center justify-between gap-2 text-[9px] font-bold uppercase tracking-wider mb-0.5">
                <span :class="msg.senderRole === 'admin' ? 'text-emerald-400' : 'text-sky-300'">
                  {{ msg.senderRole === 'admin' ? '🛡️ Soporte Oficial' : msg.senderName }}
                </span>
                <span v-if="msg.timeLabel" class="text-slate-400 font-mono">{{ msg.timeLabel }}</span>
              </div>
              <p class="whitespace-pre-wrap break-words">{{ msg.text }}</p>
            </div>
          </div>
        </div>

        <!-- Caja de envío -->
        <form @submit.prevent="sendChat()" class="p-2.5 bg-slate-900/90 border-t border-slate-800 flex items-center gap-2 shrink-0">
          <input
            v-model="draftMessage"
            type="text"
            placeholder="Escribe tu consulta en vivo..."
            class="flex-1 bg-slate-950 border border-slate-800 focus:border-emerald-400 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 outline-none"
          />
          <button
            type="submit"
            :disabled="!draftMessage.trim()"
            class="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-black text-xs transition cursor-pointer shrink-0"
          >
            Enviar
          </button>
        </form>
      </div>
    </Transition>
  </div>
</template>
