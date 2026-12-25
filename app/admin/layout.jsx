"use client"
import {useEffect,useState} from "react"
import {useAuth} from "../lib/AuthContext"
import {getFreshAccessToken} from "../lib/auth/accessToken"
import AdminSaveFeedback from "../components/admin/AdminSaveFeedback"
export default function AdminLayout({children}){
 const {user,loading}=useAuth()||{}
 const uid=user?.uid||user?.id
 const [verified,set]=useState(null),[retry,tick]=useState(0)
 useEffect(()=>{
   if(loading||!uid){set(null);return}
   let live=true,serial=0
   async function verify(){
    const current=++serial
    try{
     const token=await getFreshAccessToken()
     if(!token)throw Error()
     const res=await fetch("/api/trust/access",{headers:{Authorization:"Bearer "+token},cache:"no-store"})
     if(!res.ok)throw Error()
     const data=await res.json()
     if(live&&current===serial)set(data.id===uid?uid:false)
    }catch{if(live&&current===serial)set(false)}
   }
   void verify()
   window.addEventListener("focus",verify)
   return()=>{live=false;window.removeEventListener("focus",verify)}
 },[uid,loading,retry])
 if(uid&&verified===uid&&!loading)return <>{children}<AdminSaveFeedback/></>
 return <main className="mx-auto max-w-lg p-6 text-sm" role="status">{loading||(uid&&verified===null)?"Vérification des droits…":<>Accès à l’administration indisponible. Vérifiez votre connexion et votre habilitation.<button className="block py-3 text-orange-800" onClick={()=>tick(n=>n+1)}>Réessayer</button><a href="/">Retour à l’accueil</a></>}</main>
}
