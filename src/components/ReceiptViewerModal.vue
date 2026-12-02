<script setup>
import { ref, computed, watch } from 'vue'
import { getReceipt, deleteReceipt, saveReceipt, processReceiptFile } from '../services/receiptCloudStorage'
import { useToastStore } from '../store/toast'

const props = defineProps({
  show: {
    type: Boolean,
    default: false
  },
  order: {
    type: Object,
    default: null
  },
  canConfirmClose: {
    type: Boolean,
    default: true
  }
})

const emit = defineEmits(['close', 'confirmed-close', 'receipt-purged'])

const toast = useToastStore()
const loading = ref(false)
const receiptData = ref(null)
const isZoomed = ref(false)
const manualFileInput = ref(null)
const isUploadingManualReceipt = ref(false)

const getCandidateIds = () => {
  const ids = []
  if (props.order?.id) ids.push(props.order.id)
  if (props.order?.customerNumber) ids.push(props.order.customerNumber)
  if (props.order?.clientNumber) ids.push(props.order.clientNumber)
  if (props.order?.orderId) ids.push(props.order.orderId)
  if (props.order?.id && String(props.order.id).includes('-')) {
    const parts = String(props.order.id).split('-')
    if (parts.length > 2) {
      ids.push(`${parts[0]}-${parts[1]}`)
      ids.push(parts[1])
    }
  }
  return [...new Set(ids.map(x => String(x || '').trim()).filter(Boolean))]
}

const isOrderPending = computed(() => {
  const status = props.order?.status
  const receiptStatus = props.order?.receiptStatus
  if (receiptStatus === 'verified_and_purged') return false
  if (status === 'Dispatched' || status === 'Confirmado' || status === 'Aprobado' || status === 'Entregado') {
    return false
  }
  return true
})

const loadReceipt = async () => {
  const candidateIds = getCandidateIds()
  if (candidateIds.length === 0) {
    receiptData.value = null
    return
  }
  loading.value = true
  isZoomed.value = false
  try {
    let data = null
    for (const cid of candidateIds) {
      data = await getReceipt(cid, candidateIds)
      if (data && data.dataUrl) break
    }

    if (!data && props.order?.receiptDataUrl) {
      data = {
        orderId: props.order.id || candidateIds[0],
        dataUrl: props.order.receiptDataUrl,
        fileName: props.order.receiptFileName || 'comprobante.jpg',
        fileType: props.order.receiptFileType || 'image/jpeg',
        fileSize: props.order.receiptFileSize || 0,
        customerName: props.order.customerName || '',
        customerPhone: props.order.customerPhone || '',
        amount: props.order.clientPrice || props.order.totalAmount || 0,
        uploadedAt: props.order.createdDate || props.order.createdAt || new Date().toISOString()
      }
    }
    receiptData.value = data
  } catch (err) {
    console.warn('Error al cargar comprobante:', err)
    receiptData.value = null
  } finally {
    loading.value = false
  }
}

const sendingTelegram = ref(false)

const sendReceiptToTelegram = async () => {
  if (!receiptData.value?.dataUrl) {
    toast.add('No hay archivo de comprobante para enviar', 'warning')
    return
  }
  sendingTelegram.value = true
  try {
    const candidateIds = getCandidateIds()
    const primaryId = props.order?.id || receiptData.value.orderId || candidateIds[0] || 'S/N'
    const res = await fetch('/api/notify-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sendReceiptOnly: true,
        orderId: primaryId,
        clientNumber: props.order?.clientNumber || props.order?.customerNumber || primaryId,
        digitalOrderIds: candidateIds,
        customerName: props.order?.customerName || receiptData.value.customerName,
        customerPhone: props.order?.customerPhone || receiptData.value.customerPhone,
        amount: props.order?.clientPrice || props.order?.totalAmount || receiptData.value.amount || 0,
        receipt: {
          orderId: primaryId,
          fileName: receiptData.value.fileName,
          fileType: receiptData.value.fileType,
          fileSize: receiptData.value.fileSize,
          dataUrl: receiptData.value.dataUrl,
          customerName: props.order?.customerName || receiptData.value.customerName,
          customerPhone: props.order?.customerPhone || receiptData.value.customerPhone,
          amount: props.order?.clientPrice || props.order?.totalAmount || receiptData.value.amount || 0
        }
      })
    })
    const data = await res.json()
    if (res.ok && data.success) {
      toast.add('🚀 ¡Comprobante enviado al Bot de Telegram exitosamente!', 'success')
    } else {
      throw new Error(data.error || 'Error al conectar con Telegram')
    }
  } catch (err) {
    console.error('Error enviando comprobante a Telegram:', err)
    toast.add('Error al enviar comprobante a Telegram: ' + (err?.message || err), 'error')
  } finally {
    sendingTelegram.value = false
  }
}

const triggerManualUpload = () => {
  manualFileInput.value?.click()
}

const handleManualReceiptFile = async (e) => {
  const file = e.target.files?.[0]
  if (!file) return
  isUploadingManualReceipt.value = true
  try {
    const processed = await processReceiptFile(file)
    const candidateIds = getCandidateIds()
    const primaryId = props.order?.id || candidateIds[0] || `ORD-${Date.now()}`
    
    await saveReceipt(primaryId, {
      ...processed,
      customerName: props.order?.customerName || '',
      customerPhone: props.order?.customerPhone || '',
      amount: props.order?.clientPrice || props.order?.totalAmount || 0
    }, candidateIds)

    if (props.order) {
      props.order.hasReceipt = true
      props.order.receiptFileName = processed.fileName
      props.order.receiptFileType = processed.fileType
      props.order.receiptFileSize = processed.fileSize
      props.order.voucher = `Comprobante en Nube (${processed.fileName})`
    }

    receiptData.value = {
      orderId: primaryId,
      ...processed,
      customerName: props.order?.customerName || '',
      customerPhone: props.order?.customerPhone || '',
      amount: props.order?.clientPrice || props.order?.totalAmount || 0,
      uploadedAt: new Date().toISOString()
    }

    toast.add('✅ ¡Comprobante guardado en la nube con éxito!', 'success')
  } catch (err) {
    console.error('Error al procesar comprobante manual:', err)
    toast.add('Error al subir comprobante: ' + (err?.message || err), 'error')
  } finally {
    isUploadingManualReceipt.value = false
    if (e.target) e.target.value = ''
  }
}

const requestReceiptViaWhatsApp = () => {
  const phone = String(props.order?.customerPhone || '').replace(/[^0-9]/g, '')
  if (!phone) {
    toast.add('El pedido no tiene registrado número de WhatsApp del cliente', 'warning')
    return
  }
  const orderRef = props.order?.id || props.order?.clientNumber || 'de tu pedido'
  const customerName = props.order?.customerName ? ` ${props.order.customerName}` : ''
  const text = `Hola${customerName}, te escribimos desde StreamePro por tu pedido #${orderRef}. ¿Nos podrías reenviar por aquí la captura o foto de tu comprobante de pago para procesar la entrega de tus cuentas de inmediato? ¡Muchas gracias!`
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank')
}

watch(() => props.show, (newVal) => {
  if (newVal && props.order) {
    loadReceipt()
  } else {
    receiptData.value = null
  }
})

watch(() => props.order?.id, () => {
  if (props.show && props.order) {
    loadReceipt()
  }
})

const handlePurgeReceiptOnly = async () => {
  if (!props.order?.id) return
  if (!confirm('¿Deseas eliminar este archivo de comprobante de la mini nube? Esta acción liberará espacio de almacenamiento de forma inmediata.')) {
    return
  }

  const candidateIds = getCandidateIds()
  const success = await deleteReceipt(props.order.id, candidateIds)
  if (success) {
    receiptData.value = null
    emit('receipt-purged', props.order.id)
    toast.add('Comprobante eliminado de la mini nube con éxito', 'success')
  } else {
    toast.add('No se pudo eliminar el comprobante', 'error')
  }
}

const handleConfirmClose = () => {
  if (!props.order) return
  emit('confirmed-close', props.order)
}

const downloadReceipt = () => {
  if (!receiptData.value?.dataUrl) return
  const a = document.createElement('a')
  a.href = receiptData.value.dataUrl
  a.download = receiptData.value.fileName || `comprobante-${props.order?.id || 'orden'}`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  toast.add('Descargando comprobante...', 'info')
}
</script>

<template>
  <div 
    v-if="show" 
    class="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-5 pt-16 sm:pt-6 pb-6 overflow-y-auto overscroll-contain bg-black/85 backdrop-blur-md animate-in fade-in duration-200"
  >
    <div class="bg-slate-900 border border-slate-700/80 w-full max-w-2xl rounded-3xl p-5 sm:p-7 shadow-2xl relative space-y-4 max-h-[92vh] flex flex-col text-white">
      
      <!-- Encabezado con información del pedido -->
      <div class="flex justify-between items-start border-b border-slate-800 pb-3.5 shrink-0">
        <div class="space-y-1">
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-xl">☁️</span>
            <h3 class="text-base sm:text-lg font-black text-white">
              Comprobante de Pago en Nube Oficial
            </h3>
            <span class="text-[10px] font-mono font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30 px-2 py-0.5 rounded-full">
              {{ order?.id || order?.clientNumber }}
            </span>
            <span class="text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded-full">
              Sincronizado
            </span>
          </div>
          <p class="text-xs text-slate-400">
            Cliente: <strong class="text-white">{{ order?.customerName }}</strong>
            <span v-if="order?.customerPhone" class="text-slate-500"> • {{ order.customerPhone }}</span>
            <span v-if="order?.platform" class="text-sky-400"> • {{ order.platform }}</span>
            <span v-if="order?.clientPrice || order?.totalAmount" class="text-emerald-400 font-bold">
              • ${{ ((order.clientPrice || order.totalAmount) || 0).toLocaleString() }} ARS
            </span>
          </p>
        </div>
        
        <button @click="emit('close')" type="button" class="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-800/90 hover:bg-slate-700 active:scale-95 text-slate-300 hover:text-white border border-slate-700/80 shadow-md flex items-center justify-center text-sm sm:text-base font-bold transition-all shrink-0 cursor-pointer ml-auto" title="Cerrar modal">✕</button>
      </div>

      <!-- Estado: Cargando -->
      <div v-if="loading" class="py-16 text-center space-y-3">
        <div class="w-10 h-10 border-4 border-brand-accent border-t-transparent rounded-full animate-spin mx-auto"></div>
        <p class="text-xs text-slate-400 font-medium">Recuperando comprobante desde la nube...</p>
      </div>

      <!-- Estado: Comprobante encontrado -->
      <div v-else-if="receiptData" class="flex-1 overflow-y-auto space-y-3.5 pr-1 custom-scrollbar">
        
        <!-- Barra de estado del archivo -->
        <div class="bg-slate-950/80 p-3 rounded-2xl border border-slate-800 flex flex-wrap justify-between items-center gap-2 text-xs">
          <div class="flex items-center gap-2">
            <span class="text-base">{{ receiptData.fileType === 'application/pdf' ? '📄' : '🖼️' }}</span>
            <div>
              <p class="font-bold text-slate-200 truncate max-w-xs">{{ receiptData.fileName }}</p>
              <p class="text-[10px] text-slate-400">
                {{ receiptData.fileType === 'application/pdf' ? 'Documento PDF' : 'Imagen JPG/PNG' }} • 
                {{ Math.round((receiptData.fileSize || 0) / 1024) }} KB • 
                Subido: {{ new Date(receiptData.uploadedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}
              </p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button 
              @click="sendReceiptToTelegram" 
              :disabled="sendingTelegram"
              class="px-3 py-1.5 bg-sky-600/30 hover:bg-sky-600/50 text-sky-200 hover:text-white border border-sky-500/40 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Enviar o reenviar este comprobante al Bot de Telegram oficial"
            >
              <span>{{ sendingTelegram ? '⏳' : '✈️' }}</span>
              <span>{{ sendingTelegram ? 'Enviando...' : 'Bot Telegram' }}</span>
            </button>
            <button 
              @click="downloadReceipt" 
              class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <span>📥</span>
              <span>Descargar</span>
            </button>
            <button 
              v-if="receiptData.fileType !== 'application/pdf'"
              @click="isZoomed = !isZoomed" 
              class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl font-bold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <span>{{ isZoomed ? '🔍 Ajustar' : '🔍 Ampliar' }}</span>
            </button>
          </div>
        </div>

        <!-- Renderizado de Imagen -->
        <div 
          v-if="receiptData.fileType !== 'application/pdf'" 
          class="bg-black/60 rounded-2xl p-2 border border-slate-800/80 flex items-center justify-center overflow-hidden min-h-[260px] max-h-[50vh]"
        >
          <img 
            :src="receiptData.dataUrl" 
            :alt="receiptData.fileName" 
            :class="[
              'rounded-xl transition-all duration-300 object-contain',
              isZoomed ? 'w-full max-h-none cursor-zoom-out' : 'max-h-[48vh] cursor-zoom-in'
            ]"
            @click="isZoomed = !isZoomed"
          />
        </div>

        <!-- Renderizado de PDF -->
        <div v-else class="space-y-2">
          <div class="h-[46vh] rounded-2xl overflow-hidden border border-slate-700/80 bg-slate-950 relative">
            <iframe 
              :src="receiptData.dataUrl" 
              class="w-full h-full border-0"
              title="Vista previa del comprobante PDF"
            ></iframe>
          </div>
          <p class="text-[11px] text-slate-400 text-center">
            Si tu navegador bloquea la vista previa interna de PDFs, puedes 
            <button @click="downloadReceipt" class="text-brand-accent underline font-bold cursor-pointer">descargarlo directamente aquí</button>.
          </p>
        </div>

        <!-- Alerta explicativa de Nube Sincronizada -->
        <div class="bg-sky-950/30 border border-sky-500/25 p-3 rounded-xl flex items-start gap-2.5 text-[11px] text-sky-200">
          <span class="text-sm shrink-0">☁️</span>
          <div>
            <strong class="font-bold text-sky-300 block">Almacenamiento Sincronizado en la Nube:</strong>
            <span>
              Este comprobante está guardado en la nube y accesible desde cualquier dispositivo, y se envía automáticamente al Bot de Telegram. 
              Al confirmar la entrega o verificar el pago, puedes conservarlo o eliminarlo de la nube con un clic para liberar espacio.
            </span>
          </div>
        </div>
      </div>

      <!-- Estado: Comprobante no localizado aún en la nube (pedido pendiente de entrega) -->
      <div v-else-if="isOrderPending" class="py-8 px-5 sm:px-8 text-center space-y-4 bg-amber-950/20 rounded-2xl border border-amber-500/30">
        <div class="w-14 h-14 rounded-2xl bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center justify-center text-3xl mx-auto shadow-inner">
          ⚠️
        </div>
        <div class="space-y-1.5 max-w-md mx-auto">
          <h4 class="font-black text-amber-200 text-base">Comprobante no localizado en la nube</h4>
          <p class="text-xs text-slate-300 leading-relaxed">
            Este pedido está pendiente de entrega y aún no se detectó el archivo de comprobante en la nube (puede haber ocurrido una desconexión o interrupción al enviar).
          </p>
          <div v-if="order?.voucher" class="font-mono text-[11px] text-amber-400/90 pt-1">
            Referencia registrada: {{ order.voucher }}
          </div>
        </div>

        <!-- Acciones de rescate -->
        <div class="flex flex-wrap items-center justify-center gap-2.5 pt-2">
          <button 
            @click="loadReceipt" 
            :disabled="loading"
            type="button"
            class="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-bold text-xs border border-slate-700 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Reintentar consultar Firestore e IndexedDB"
          >
            <span>🔄</span>
            <span>Reintentar Búsqueda</span>
          </button>

          <button 
            v-if="order?.customerPhone"
            @click="requestReceiptViaWhatsApp" 
            type="button"
            class="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold text-xs transition-all shadow-md shadow-emerald-600/30 flex items-center gap-1.5 cursor-pointer"
            title="Abrir chat de WhatsApp con mensaje listo para solicitar comprobante"
          >
            <span>💬</span>
            <span>Pedir Comprobante por WhatsApp</span>
          </button>

          <button 
            @click="triggerManualUpload" 
            :disabled="isUploadingManualReceipt"
            type="button"
            class="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl font-bold text-xs transition-all shadow-md shadow-sky-600/30 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            title="Subir JPG, PNG o PDF del comprobante que envió el cliente"
          >
            <span>📎</span>
            <span>{{ isUploadingManualReceipt ? 'Subiendo a la nube...' : 'Adjuntar Comprobante' }}</span>
          </button>
          <input 
            ref="manualFileInput" 
            type="file" 
            accept="image/*,application/pdf" 
            class="hidden" 
            @change="handleManualReceiptFile" 
          />
        </div>
      </div>

      <!-- Estado: Pedido ya entregado y comprobante depurado -->
      <div v-else class="py-10 text-center space-y-3 bg-slate-950/50 rounded-2xl border border-slate-800 p-6">
        <span class="text-4xl">🗑️</span>
        <h4 class="font-bold text-slate-300 text-sm">Comprobante verificado y depurado</h4>
        <p class="text-xs text-slate-400 max-w-md mx-auto leading-relaxed">
          El comprobante de este pedido ya fue verificado y eliminado de la mini nube al confirmar el cierre de la entrega para optimizar el almacenamiento.
        </p>
        <div v-if="order?.voucher" class="font-mono text-xs text-brand-accent pt-1">
          Referencia registrada: {{ order.voucher }}
        </div>
      </div>

      <!-- Footer con Acciones -->
      <div class="pt-3 border-t border-slate-800 flex flex-wrap gap-2.5 justify-between items-center shrink-0">
        <button 
          v-if="receiptData"
          @click="handlePurgeReceiptOnly" 
          class="px-4 py-2.5 bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-500/30 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
          title="Eliminar este archivo de comprobante de la mini nube para liberar espacio"
        >
          <span>🗑️</span>
          <span>Eliminar de la Nube</span>
        </button>

        <div class="flex items-center gap-2 ml-auto">
          <button 
            @click="emit('close')" 
            class="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
          >
            Cerrar
          </button>

          <button 
            v-if="canConfirmClose && order?.status !== 'Dispatched' && order?.status !== 'Confirmado' && order?.status !== 'Aprobado' && order?.status !== 'Entregado'"
            @click="handleConfirmClose" 
            class="px-5 py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black rounded-xl text-xs transition-all shadow-lg shadow-emerald-500/20 flex items-center gap-1.5 cursor-pointer"
          >
            <span>✓</span>
            <span>Confirmar Cierre & Entregar</span>
          </button>
        </div>
      </div>

    </div>
  </div>
</template>

<style scoped>
.custom-scrollbar::-webkit-scrollbar {
  width: 5px;
}
.custom-scrollbar::-webkit-scrollbar-track {
  background: transparent;
}
.custom-scrollbar::-webkit-scrollbar-thumb {
  background: #334155;
  border-radius: 4px;
}
</style>
