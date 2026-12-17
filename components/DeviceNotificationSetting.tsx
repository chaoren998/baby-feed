'use client'
import{useEffect,useState}from'react'
import{hasAndroidNativePush}from'@/lib/android-native-push'
import SystemNotificationSetting from './SystemNotificationSetting'
import AndroidNotificationSetting from './AndroidNotificationSetting'
export default function DeviceNotificationSetting(){const[android,setAndroid]=useState(false);useEffect(()=>setAndroid(hasAndroidNativePush()),[]);return android?<AndroidNotificationSetting/>:<SystemNotificationSetting/>}
